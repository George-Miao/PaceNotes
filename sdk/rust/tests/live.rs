#![cfg(any(feature = "reqwest", feature = "cyper"))]

use std::{
    cell::RefCell,
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    sync::mpsc,
    thread,
    time::Duration,
};

#[cfg(not(feature = "reqwest"))]
use compio_ws::tungstenite;
use futures_util::future::{AbortHandle, Abortable};
use pacenotes::{Error, ReadResult, ReadSelector, TripRead, TripReadParams};
use serde_json::{Value, json};
#[cfg(feature = "reqwest")]
use tokio_tungstenite::tungstenite;

fn change() -> Value {
    json!({
        "trip": false, "order": false, "alternatives": true, "items": ["changed"],
        "tripmates": [], "expenses": [], "payments": []
    })
}

fn snapshot(request: &Value) -> String {
    assert_eq!(request["method"], "trip.read");
    assert_eq!(request["params"], json!({"select": {"kind": "snapshot"}}));
    json!({
        "jsonrpc": "2.0", "id": request["id"],
        "result": {
            "kind": "snapshot",
            "snapshot": {
                "id": "trip", "title": "Initial", "startDate": "2026-01-01", "endDate": "2026-01-01",
                "timeZone": "UTC", "destination": {"placeId": "place"}, "tripLanguage": null,
                "distanceUnit": "metric", "defaultTravelMode": "WALKING", "calendarStartHour": 8,
                "currency": null, "days": [{"id": "day", "date": "2026-01-01"}], "order": [],
                "items": {}, "friends": {}, "expenses": {}, "settlements": {}
            },
            "versions": {
                "trip": "version", "order": "order", "items": {}, "tripmates": {},
                "expenses": {}, "payments": {}
            }
        }
    })
    .to_string()
}

fn accept(listener: &TcpListener) -> TcpStream {
    let (stream, _) = listener.accept().unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(3)))
        .unwrap();
    stream
}

fn request(stream: &TcpStream, method: &str) -> Vec<u8> {
    let mut reader = BufReader::new(stream);
    let mut lines = reader.by_ref().lines();
    assert_eq!(lines.next().unwrap().unwrap(), format!("{method} HTTP/1.1"));
    let mut length = 0;
    for line in lines {
        let line = line.unwrap();
        if line.is_empty() {
            break;
        }
        let (key, value) = line.split_once(':').unwrap();
        if key.eq_ignore_ascii_case("content-length") {
            length = value.trim().parse().unwrap();
        }
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).unwrap();
    body
}

fn serve_events(listener: TcpListener) {
    let mut events = accept(&listener);
    request(&events, "GET /api/v1/events");
    write!(events, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n: connected\n\n").unwrap();
    let mut rpc = accept(&listener);
    let body = request(&rpc, "POST /api/v1/rpc");
    let reply = snapshot(&serde_json::from_slice(&body).unwrap());
    // Send the notice before the snapshot response, not before the subscription.
    write!(events, "event: trip.changed\ndata: {}\n\n", change()).unwrap();
    write!(
        rpc,
        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
        reply.len()
    )
    .unwrap();
}

fn serve_socket(listener: TcpListener, cancel: AbortHandle, cancelled: mpsc::Receiver<()>) {
    let mut socket = tungstenite::accept(accept(&listener)).unwrap();
    let read = |socket: &mut tungstenite::WebSocket<TcpStream>| {
        serde_json::from_slice::<Value>(&socket.read().unwrap().into_data()).unwrap()
    };
    let reply = snapshot(&read(&mut socket));
    let notice = json!({"jsonrpc": "2.0", "method": "trip.changed", "params": change()});
    socket
        .send(tungstenite::Message::text(notice.to_string()))
        .unwrap();
    socket.send(tungstenite::Message::text(reply)).unwrap();

    // The request has reached the peer. Hold its reply until the caller drops the future.
    let late = snapshot(&read(&mut socket));
    cancel.abort();
    cancelled.recv_timeout(Duration::from_secs(3)).unwrap();
    let _ = socket.send(tungstenite::Message::text(late));
}

fn params() -> TripReadParams {
    TripReadParams {
        select: ReadSelector::Snapshot,
    }
}

macro_rules! live_tests {
    ($backend:ident, $client:path, $runtime:expr) => {
        mod $backend {
            use super::*;
            use $client as Client;

            #[test]
            fn sse_applies_the_snapshot_before_in_flight_notices() {
                let listener = TcpListener::bind("127.0.0.1:0").unwrap();
                let origin = format!("http://{}", listener.local_addr().unwrap());
                let server = thread::spawn(move || serve_events(listener));
                $runtime.block_on(async {
                    let client = Client::new(&origin, Some("trip".into())).unwrap();
                    let seen = RefCell::new(Vec::new());
                    let result = client
                        .subscribe_with_snapshot(
                            |snapshot, versions| {
                                seen.borrow_mut()
                                    .extend([snapshot.trip.title, versions.trip]);
                            },
                            |change| {
                                assert!(change.alternatives);
                                seen.borrow_mut().extend(change.items);
                            },
                        )
                        .await;
                    assert!(matches!(result, Err(Error::Disconnected)), "{result:?}");
                    assert_eq!(seen.into_inner(), ["Initial", "version", "changed"]);
                });
                server.join().unwrap();
            }

            #[test]
            fn websocket_queues_notices_and_retires_a_cancelled_call() {
                let listener = TcpListener::bind("127.0.0.1:0").unwrap();
                let origin = format!("http://{}", listener.local_addr().unwrap());
                let (cancel, registration) = AbortHandle::new_pair();
                let (release, cancelled) = mpsc::channel();
                let server = thread::spawn(move || serve_socket(listener, cancel, cancelled));
                $runtime.block_on(async {
                    let client = Client::new(&origin, Some("trip".into())).unwrap();
                    let mut socket = client.websocket().await.unwrap();
                    let read = socket.call::<TripRead>(params()).await.unwrap();
                    let ReadResult::Snapshot { snapshot, .. } = read else {
                        panic!("expected a snapshot");
                    };
                    assert_eq!(snapshot.trip.title, "Initial");
                    let change = socket.next_notice().await.unwrap();
                    assert!(change.alternatives);
                    assert_eq!(change.items, ["changed"]);
                    let call = socket.call::<TripRead>(params());
                    assert!(Abortable::new(call, registration).await.is_err());
                    release.send(()).unwrap();
                    assert!(matches!(
                        socket.call::<TripRead>(params()).await,
                        Err(Error::Disconnected)
                    ));
                    assert!(matches!(
                        socket.next_notice().await,
                        Err(Error::Disconnected)
                    ));
                });
                server.join().unwrap();
            }
        }
    };
}

#[cfg(feature = "reqwest")]
live_tests!(
    reqwest,
    pacenotes::ReqwestClient,
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap()
);
#[cfg(feature = "cyper")]
live_tests!(
    cyper,
    pacenotes::CyperClient,
    compio_runtime::Runtime::new().unwrap()
);
