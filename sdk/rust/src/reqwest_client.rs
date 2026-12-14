//! Tokio backend: reqwest HTTP and SSE; tokio-tungstenite WebSocket.

use std::{
    collections::VecDeque,
    sync::atomic::{AtomicU64, Ordering},
};

use futures_util::{SinkExt, StreamExt, future::BoxFuture};
use tokio_tungstenite::tungstenite::{Message, client::IntoClientRequest};

use crate::{auth::Auth, wire, *};

type Provider = Box<dyn Fn() -> BoxFuture<'static, Result<String, Error>> + Send + Sync>;

pub struct Client {
    endpoints: wire::Endpoints,
    auth: Auth<Provider>,
    http: reqwest::Client,
    next_id: AtomicU64,
}

impl Client {
    /// Set `trip_id` to None for bootstrap (create and place search).
    /// Keep the trip ID private. This type does not print it in Debug output.
    pub fn new(base_url: &str, trip_id: Option<String>) -> Result<Self, Error> {
        Ok(Self {
            endpoints: wire::Endpoints::new(base_url)?,
            auth: Auth::new(trip_id)?,
            http: reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .map_err(|_| Error::Transport("HTTP client initialization failed"))?,
            next_id: AtomicU64::new(1),
        })
    }

    /// Obtain the current access token for each HTTP request or WebSocket handshake.
    pub fn with_credential_provider<F, Fut>(mut self, provider: F) -> Result<Self, Error>
    where
        F: Fn() -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<String, Error>> + Send + 'static,
    {
        self.endpoints.require_secure()?;
        self.auth
            .set_provider(Box::new(move || Box::pin(provider())));
        Ok(self)
    }

    async fn send(&self, builder: reqwest::RequestBuilder) -> Result<reqwest::Response, Error> {
        let mut request = builder
            .build()
            .map_err(|_| Error::Configuration("HTTP request is invalid"))?;
        self.auth.apply(request.headers_mut()).await?;
        self.http
            .execute(request)
            .await
            .map_err(|_| Error::Transport("HTTP request failed"))
    }

    pub async fn call<M: Method>(&self, params: impl Into<M::Params>) -> Result<M::Result, Error> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let request = wire::request::<M>(id, &params.into())?;
        let send = self
            .http
            .post(self.endpoints.rpc.clone())
            .header(reqwest::header::CONTENT_TYPE, "application/json")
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
        // JSON-RPC errors retain their codes, data, and current conflict records.
        match wire::response(id, &body) {
            Err(Error::Codec(_)) if !status.is_success() => Err(Error::HttpStatus(status.as_u16())),
            result => result,
        }
    }

    client_methods!();

    async fn open_events(&self) -> Result<reqwest::Response, Error> {
        self.auth.require_trip()?;
        let send = self
            .http
            .get(self.endpoints.events.clone())
            .header(reqwest::header::ACCEPT, "text/event-stream");
        let reply = self.send(send).await?;
        if reply.status() != http::StatusCode::OK {
            return Err(Error::HttpStatus(reply.status().as_u16()));
        }
        Ok(reply)
    }

    /// Connect a native JSON-RPC WebSocket with the same trip identity as HTTP calls.
    /// For live updates, request a snapshot on this socket before `next_notice`.
    pub async fn websocket(&self) -> Result<Socket, Error> {
        let mut request = self
            .endpoints
            .ws
            .as_str()
            .into_client_request()
            .map_err(|_| Error::Configuration("WebSocket URL is invalid"))?;
        self.auth.apply(request.headers_mut()).await?;
        let (stream, _) = tokio_tungstenite::connect_async(request)
            .await
            .map_err(|_| Error::Transport("WebSocket connection failed"))?;
        Ok(Socket::new(stream))
    }
}

socket!(
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>
);
