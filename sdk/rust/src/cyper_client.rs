//! Compio backend: Cyper HTTP and SSE; compio-ws native WebSocket.

use std::{
    collections::VecDeque,
    sync::atomic::{AtomicU64, Ordering},
};

use compio_ws::tungstenite::{Message, client::IntoClientRequest};
use futures_util::{StreamExt, future::LocalBoxFuture};

use crate::{auth::Auth, sse::Decoder, wire, *};

type Provider = Box<dyn Fn() -> LocalBoxFuture<'static, Result<String, Error>>>;

pub struct Client {
    endpoints: wire::Endpoints,
    auth: Auth<Provider>,
    http: cyper::Client,
    next_id: AtomicU64,
}

impl Client {
    /// Set `trip_id` to None for bootstrap (create and place search).
    /// Keep the trip ID private. This type does not print it in Debug output.
    pub fn new(base_url: &str, trip_id: Option<String>) -> Result<Self, Error> {
        Ok(Self {
            endpoints: wire::Endpoints::new(base_url)?,
            auth: Auth::new(trip_id)?,
            http: cyper::Client::builder()
                .redirect(cyper::redirect::Policy::none())
                .build()
                .map_err(|_| Error::Transport("HTTP client initialization failed"))?,
            next_id: AtomicU64::new(1),
        })
    }

    /// Obtain the current access token on this runtime for each request or handshake.
    pub fn with_credential_provider<F, Fut>(mut self, provider: F) -> Result<Self, Error>
    where
        F: Fn() -> Fut + 'static,
        Fut: Future<Output = Result<String, Error>> + 'static,
    {
        self.endpoints.require_secure()?;
        self.auth
            .set_provider(Box::new(move || Box::pin(provider())));
        Ok(self)
    }

    async fn send(&self, builder: cyper::RequestBuilder) -> Result<cyper::Response, Error> {
        let mut request = builder.build();
        self.auth.apply(request.headers_mut()).await?;
        self.http
            .execute(request)
            .await
            .map_err(|_| Error::Transport("HTTP request failed"))
    }

    pub async fn call<M: Method>(&self, params: M::Params) -> Result<M::Result, Error> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let request = wire::request::<M>(id, &params)?;
        let send = self
            .http
            .post(self.endpoints.rpc.as_str())
            .map_err(|_| Error::Configuration("RPC URL is invalid"))?
            .header("content-type", "application/json")
            .map_err(|_| Error::Configuration("request header is invalid"))?
            .body(request);
        let reply = self.send(send).await?;
        let status = reply.status();
        if status.is_redirection() {
            return Err(Error::HttpStatus(status.as_u16()));
        }
        let body = reply
            .bytes()
            .await
            .map_err(|_| Error::Transport("HTTP response failed"))?;
        match wire::response(id, &body) {
            Err(Error::Codec(_)) if !status.is_success() => Err(Error::HttpStatus(status.as_u16())),
            result => result,
        }
    }

    client_methods!();

    /// Consume Cyper's SSE byte stream until it closes or the caller cancels this future.
    /// After reconnect, call `trip.read`; notices do not carry full records or replay.
    pub async fn subscribe(&self, mut on_change: impl FnMut(TripChange)) -> Result<(), Error> {
        self.auth.require_trip()?;
        let send = self
            .http
            .get(self.endpoints.events.as_str())
            .map_err(|_| Error::Configuration("events URL is invalid"))?
            .header("accept", "text/event-stream")
            .map_err(|_| Error::Configuration("request header is invalid"))?;
        let reply = self.send(send).await?;
        if !reply.status().is_success() {
            return Err(Error::HttpStatus(reply.status().as_u16()));
        }
        let mut decoder = Decoder::default();
        let mut stream = reply.bytes_stream();
        while let Some(chunk) = stream.next().await {
            decoder.push(
                &chunk.map_err(|_| Error::Transport("SSE stream failed"))?,
                &mut on_change,
            )?;
        }
        Err(Error::Disconnected)
    }

    /// Connect a native JSON-RPC WebSocket with the same trip identity as HTTP calls.
    pub async fn websocket(&self) -> Result<Socket, Error> {
        let mut request = self
            .endpoints
            .ws
            .as_str()
            .into_client_request()
            .map_err(|_| Error::Configuration("WebSocket URL is invalid"))?;
        self.auth.apply(request.headers_mut()).await?;
        let (stream, _) = compio_ws::connect_async(request)
            .await
            .map_err(|_| Error::Transport("WebSocket connection failed"))?;
        Ok(Socket {
            stream,
            next_id: 1,
            notices: VecDeque::new(),
        })
    }
}

pub struct Socket {
    stream: compio_ws::WebSocketStream<compio_net::TcpStream>,
    next_id: u64,
    notices: VecDeque<TripChange>,
}

impl Socket {
    /// Calls use a single in-flight request per socket. Notices received during a call are queued.
    pub async fn call<M: Method>(&mut self, params: M::Params) -> Result<M::Result, Error> {
        let id = self.next_id;
        self.next_id += 1;
        let text = String::from_utf8(wire::request::<M>(id, &params)?)
            .map_err(|_| Error::Protocol("outgoing JSON is not UTF-8"))?;
        self.stream
            .send(Message::Text(text.into()))
            .await
            .map_err(|_| Error::Transport("WebSocket send failed"))?;
        loop {
            let frame = self.next_frame().await?.into_data();
            if wire::is_notice(&frame)? {
                self.notices.push_back(wire::notice(&frame)?);
            } else {
                return wire::response(id, &frame);
            }
        }
    }

    pub async fn next_notice(&mut self) -> Result<TripChange, Error> {
        if let Some(change) = self.notices.pop_front() {
            return Ok(change);
        }
        let frame = self.next_frame().await?.into_data();
        if wire::is_notice(&frame)? {
            wire::notice(&frame)
        } else {
            Err(Error::Protocol(
                "unexpected WebSocket response without a pending call",
            ))
        }
    }

    async fn next_frame(&mut self) -> Result<Message, Error> {
        loop {
            match self.stream.read().await {
                Ok(frame @ (Message::Text(_) | Message::Binary(_))) => return Ok(frame),
                Ok(Message::Close(_)) => return Err(Error::Disconnected),
                Ok(_) => continue,
                Err(_) => return Err(Error::Transport("WebSocket receive failed")),
            }
        }
    }

    pub async fn close(mut self) -> Result<(), Error> {
        self.stream
            .close(None)
            .await
            .map_err(|_| Error::Transport("WebSocket close failed"))
    }
}
