// The two backends use different versions of Tungstenite. Keep request ownership,
// response matching and notice delivery identical for both concrete stream types.
macro_rules! socket {
    ($stream:ty) => {
        pub struct Socket {
            stream: Option<$stream>,
            next_id: u64,
            notices: VecDeque<TripChange>,
        }

        impl Socket {
            fn new(stream: $stream) -> Self {
                Self {
                    stream: Some(stream),
                    next_id: 1,
                    notices: VecDeque::new(),
                }
            }

            /// Send one request and queue notices until the reply arrives.
            /// If you cancel a call in progress, open a new socket. The server may
            /// have applied a write even if you did not receive its reply.
            pub async fn call<M: Method>(
                &mut self,
                params: impl Into<M::Params>,
            ) -> Result<M::Result, Error> {
                let id = self.next_id;
                let text = String::from_utf8(wire::request::<M>(id, &params.into())?)
                    .map_err(|_| Error::Protocol("outgoing JSON is not UTF-8"))?;
                // The future owns the connection until a matching reply proves it
                // is safe to reuse. Cancellation drops the stream with the future.
                let mut stream = self.stream.take().ok_or(Error::Disconnected)?;
                self.next_id += 1;
                stream
                    .send(Message::Text(text.into()))
                    .await
                    .map_err(|_| Error::Transport("WebSocket send failed"))?;
                loop {
                    let frame = Self::next_frame(&mut stream).await?.into_data();
                    if wire::is_notice(&frame)? {
                        self.notices.push_back(wire::notice(&frame)?);
                        continue;
                    }
                    let result = wire::response(id, &frame);
                    if matches!(result, Ok(_) | Err(Error::Rpc(_))) {
                        self.stream = Some(stream);
                    }
                    return result;
                }
            }

            /// Read queued notices first, in the order the server sent them.
            pub async fn next_notice(&mut self) -> Result<TripChange, Error> {
                let stream = self.stream.as_mut().ok_or(Error::Disconnected)?;
                if let Some(change) = self.notices.pop_front() {
                    return Ok(change);
                }
                let frame = Self::next_frame(stream).await?.into_data();
                if wire::is_notice(&frame)? {
                    wire::notice(&frame)
                } else {
                    Err(Error::Protocol(
                        "unexpected WebSocket response without a pending call",
                    ))
                }
            }

            async fn next_frame(stream: &mut $stream) -> Result<Message, Error> {
                loop {
                    match stream.next().await {
                        Some(Ok(frame @ (Message::Text(_) | Message::Binary(_)))) => {
                            return Ok(frame);
                        }
                        Some(Ok(Message::Close(_))) | None => return Err(Error::Disconnected),
                        Some(Ok(_)) => continue,
                        Some(Err(_)) => return Err(Error::Transport("WebSocket receive failed")),
                    }
                }
            }

            pub async fn close(self) -> Result<(), Error> {
                let Some(mut stream) = self.stream else {
                    return Ok(());
                };
                stream
                    .close(None)
                    .await
                    .map_err(|_| Error::Transport("WebSocket close failed"))
            }
        }
    };
}
