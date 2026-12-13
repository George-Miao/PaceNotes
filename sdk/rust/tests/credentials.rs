#![cfg(any(feature = "reqwest", feature = "cyper"))]

use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    net::{SocketAddr, TcpListener, TcpStream},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
    thread::{self, JoinHandle},
};

#[cfg(not(feature = "reqwest"))]
use compio_ws::tungstenite::handshake::derive_accept_key;
use pacenotes::{Error, PlaceSearchParams};
#[cfg(feature = "reqwest")]
use tokio_tungstenite::tungstenite::handshake::derive_accept_key;

const TRIP: &str = "known-trip-0123456789";
type Seen = (String, Option<String>, Option<String>);

struct Endpoint {
    addr: SocketAddr,
    seen: Arc<Mutex<Vec<Seen>>>,
    worker: Option<JoinHandle<()>>,
}

impl Endpoint {
    fn new(redirect: Option<SocketAddr>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let requests = Arc::clone(&seen);
        let worker = thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(&mut stream);
                let mut first = String::new();
                if reader.read_line(&mut first).unwrap() == 0 {
                    break;
                }
                let path = first.split_whitespace().nth(1).unwrap();
                let mut headers = HashMap::new();
                for line in reader.by_ref().lines() {
                    let line = line.unwrap();
                    if line.is_empty() {
                        break;
                    }
                    let (name, value) = line.split_once(':').unwrap();
                    headers.insert(name.to_ascii_lowercase(), value.trim().to_owned());
                }
                let mut body = vec![
                    0;
                    headers
                        .get("content-length")
                        .map_or(0, |n| n.parse().unwrap())
                ];
                reader.read_exact(&mut body).unwrap();
                requests.lock().unwrap().push((
                    path.into(),
                    headers.remove("authorization"),
                    headers.remove("x-pacenotes-trip-id"),
                ));
                if let Some(to) = redirect {
                    let scheme = if path == "/api/v1/ws" { "ws" } else { "http" };
                    write!(stream, "HTTP/1.1 307 Temporary Redirect\r\nLocation: {scheme}://{to}/other\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
                } else if let Some(key) = headers.get("sec-websocket-key") {
                    let accept = derive_accept_key(key.as_bytes());
                    write!(stream, "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: {accept}\r\n\r\n").unwrap();
                } else {
                    let body = if body.is_empty() {
                        String::new()
                    } else {
                        let request: serde_json::Value = serde_json::from_slice(&body).unwrap();
                        serde_json::json!({"jsonrpc": "2.0", "id": request["id"], "result": {"places": []}}).to_string()
                    };
                    write!(
                        stream,
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    )
                    .unwrap();
                }
            }
        });
        Self {
            addr,
            seen,
            worker: Some(worker),
        }
    }

    fn origin(&self) -> String {
        format!("http://{}", self.addr)
    }
}

impl Drop for Endpoint {
    fn drop(&mut self) {
        // EOF wakes the listener even if an assertion panics before all exchanges.
        drop(TcpStream::connect(self.addr));
        self.worker.take().unwrap().join().unwrap();
    }
}

fn search() -> PlaceSearchParams {
    PlaceSearchParams {
        query: "Oslo".into(),
        language: None,
    }
}

macro_rules! check_wire {
    ($client:ty) => {{
        let server = Endpoint::new(None);
        let origin = server.origin();
        <$client>::new(&origin, None)
            .unwrap()
            .place_search(search())
            .await
            .unwrap();
        <$client>::new(&origin, Some(TRIP.into()))
            .unwrap()
            .place_search(search())
            .await
            .unwrap();
        <$client>::new(&origin, None)
            .unwrap()
            .with_credential("api-key")
            .unwrap()
            .place_search(search())
            .await
            .unwrap();
        let generation = AtomicUsize::new(1);
        let client = <$client>::new(&origin, Some(TRIP.into()))
            .unwrap()
            .with_credential_provider(move || {
                let n = generation.fetch_add(1, Ordering::Relaxed);
                async move { Ok(format!("token-{n}")) }
            })
            .unwrap();
        client.place_search(search()).await.unwrap();
        for _ in 0..2 {
            assert!(matches!(
                client.subscribe(|_| {}).await,
                Err(Error::Disconnected)
            ));
            drop(client.websocket().await.unwrap());
        }
        let guard = server.seen.lock().unwrap();
        let seen: Vec<_> = guard
            .iter()
            .map(|(p, b, t)| (p.as_str(), b.as_deref(), t.as_deref()))
            .collect();
        assert_eq!(
            seen,
            [
                ("/api/v1/rpc", None, None),
                ("/api/v1/rpc", Some("Bearer known-trip-0123456789"), None),
                ("/api/v1/rpc", Some("Bearer api-key"), None),
                ("/api/v1/rpc", Some("Bearer token-1"), Some(TRIP)),
                ("/api/v1/events", Some("Bearer token-2"), Some(TRIP)),
                ("/api/v1/ws", Some("Bearer token-3"), Some(TRIP)),
                ("/api/v1/events", Some("Bearer token-4"), Some(TRIP)),
                ("/api/v1/ws", Some("Bearer token-5"), Some(TRIP)),
            ]
        );
        drop(guard);

        let other = Endpoint::new(None);
        let redirect = Endpoint::new(Some(other.addr));
        let client = <$client>::new(&redirect.origin(), Some(TRIP.into()))
            .unwrap()
            .with_credential("api-key")
            .unwrap();
        assert!(matches!(
            client.place_search(search()).await,
            Err(Error::HttpStatus(307))
        ));
        assert!(matches!(
            client.subscribe(|_| {}).await,
            Err(Error::HttpStatus(307))
        ));
        assert!(client.websocket().await.is_err());
        assert!(other.seen.lock().unwrap().is_empty());
    }};
}

#[cfg(feature = "reqwest")]
#[test]
fn reqwest_credentials_stay_with_the_selected_origin() {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap()
        .block_on(async { check_wire!(pacenotes::ReqwestClient) });
}

#[cfg(feature = "cyper")]
#[test]
fn cyper_credentials_stay_with_the_selected_origin() {
    compio_runtime::Runtime::new()
        .unwrap()
        .block_on(async { check_wire!(pacenotes::CyperClient) });
}
