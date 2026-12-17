//! Typed PaceNotes v1 JSON-RPC clients. Enable `reqwest` for Tokio or `cyper` for Compio.
//! Clients do not retry writes or retain a trip snapshot. For live updates, use
//! `subscribe_with_snapshot` or call `trip.read` on the new WebSocket.

// Both clients expose the same named methods and a generic call::<Method> entry point.
// Each named method accepts its complete by-name JSON-RPC params object.
#[cfg(any(feature = "reqwest", feature = "cyper"))]
macro_rules! client_methods {
    () => {
        /// Use a raw API key or OAuth access token. Without this option the trip ID is the bearer.
        pub fn with_credential(mut self, token: impl AsRef<str>) -> Result<Self, Error> {
            self.endpoints.require_secure()?;
            self.auth.set_token(token.as_ref())?;
            Ok(self)
        }

        /// Receive SSE notices without an initial read. There is no replay.
        /// Use `subscribe_with_snapshot` to initialize or refresh a trip view.
        pub async fn subscribe(&self, on_change: impl FnMut(TripChange)) -> Result<(), Error> {
            let events = self.open_events().await?;
            crate::sse::consume(events.bytes_stream(), on_change).await
        }

        /// Subscribe first, then read a snapshot. The open response buffers notices
        /// until `on_snapshot` returns. Repeat this sequence after each disconnect.
        pub async fn subscribe_with_snapshot(
            &self,
            on_snapshot: impl FnOnce(Snapshot, RecordVersions),
            on_change: impl FnMut(TripChange),
        ) -> Result<(), Error> {
            let events = self.open_events().await?;
            let read = self
                .trip_read(TripReadParams {
                    select: ReadSelector::Snapshot,
                })
                .await?;
            let ReadResult::Snapshot { snapshot, versions } = read else {
                return Err(Error::Protocol("expected a trip snapshot"));
            };
            on_snapshot(snapshot, versions);
            crate::sse::consume(events.bytes_stream(), on_change).await
        }

        pub async fn trip_create(
            &self,
            params: TripCreateParams,
        ) -> Result<TripCreateResult, Error> {
            self.call::<TripCreate>(params).await
        }
        pub async fn place_search(
            &self,
            params: PlaceSearchParams,
        ) -> Result<PlaceSearchResult, Error> {
            self.call::<PlaceSearch>(params).await
        }
        pub async fn gohan_search(
            &self,
            params: GohanSearchParams,
        ) -> Result<GohanSearchResult, Error> {
            self.call::<GohanSearch>(params).await
        }
        pub async fn gohan_near_item(
            &self,
            params: impl Into<OnRoute<GohanNearItemParams>>,
        ) -> Result<GohanSearchResult, Error> {
            self.call::<GohanNearItem>(params).await
        }
        pub async fn gohan_get(&self, params: GohanGetParams) -> Result<GohanDetail, Error> {
            self.call::<GohanGet>(params).await
        }
        pub async fn gohan_add(&self, params: GohanAddParams) -> Result<GohanAddResult, Error> {
            self.call::<GohanAdd>(params).await
        }
        pub async fn gohan_set_wanted(
            &self,
            params: GohanSetWantedParams,
        ) -> Result<GohanDetail, Error> {
            self.call::<GohanSetWanted>(params).await
        }
        pub async fn trip_read(
            &self,
            params: impl Into<OnRoute<TripReadParams>>,
        ) -> Result<ReadResult, Error> {
            self.call::<TripRead>(params).await
        }
        pub async fn alternatives_update(
            &self,
            params: AlternativesUpdateParams,
        ) -> Result<AlternativesRead, Error> {
            self.call::<AlternativesUpdate>(params).await
        }
        pub async fn trip_update(
            &self,
            params: TripUpdateParams,
        ) -> Result<Versioned<TripRecord>, Error> {
            self.call::<TripUpdate>(params).await
        }
        pub async fn trip_set_dates(
            &self,
            params: TripSetDatesParams,
        ) -> Result<Versioned<TripRecord>, Error> {
            self.call::<TripSetDates>(params).await
        }
        pub async fn trip_change_currency(
            &self,
            params: TripChangeCurrencyParams,
        ) -> Result<Versioned<TripRecord>, Error> {
            self.call::<TripChangeCurrency>(params).await
        }
        pub async fn item_create(
            &self,
            params: impl Into<OnRoute<ItemCreateParams>>,
        ) -> Result<ItemResult, Error> {
            self.call::<ItemCreate>(params).await
        }
        pub async fn item_update(
            &self,
            params: impl Into<OnRoute<ItemUpdateParams>>,
        ) -> Result<ItemResult, Error> {
            self.call::<ItemUpdate>(params).await
        }
        pub async fn item_move(
            &self,
            params: impl Into<OnRoute<ItemMoveParams>>,
        ) -> Result<ItemResult, Error> {
            self.call::<ItemMove>(params).await
        }
        pub async fn item_reorder(
            &self,
            params: impl Into<OnRoute<ItemReorderParams>>,
        ) -> Result<ItemReorderResult, Error> {
            self.call::<ItemReorder>(params).await
        }
        pub async fn item_remove(
            &self,
            params: impl Into<OnRoute<ItemRemoveParams>>,
        ) -> Result<ItemRemoveResult, Error> {
            self.call::<ItemRemove>(params).await
        }
        pub async fn tripmate_create(
            &self,
            params: TripmateCreateParams,
        ) -> Result<Versioned<Tripmate>, Error> {
            self.call::<TripmateCreate>(params).await
        }
        pub async fn tripmate_update(
            &self,
            params: TripmateUpdateParams,
        ) -> Result<Versioned<Tripmate>, Error> {
            self.call::<TripmateUpdate>(params).await
        }
        pub async fn tripmate_remove(&self, params: RemoveParams) -> Result<RemoveResult, Error> {
            self.call::<TripmateRemove>(params).await
        }
        pub async fn expense_create(
            &self,
            params: impl Into<OnRoute<ExpenseCreateParams>>,
        ) -> Result<Versioned<ExpenseRecord>, Error> {
            self.call::<ExpenseCreate>(params).await
        }
        pub async fn expense_update(
            &self,
            params: impl Into<OnRoute<ExpenseUpdateParams>>,
        ) -> Result<Versioned<ExpenseRecord>, Error> {
            self.call::<ExpenseUpdate>(params).await
        }
        pub async fn expense_remove(&self, params: RemoveParams) -> Result<RemoveResult, Error> {
            self.call::<ExpenseRemove>(params).await
        }
        pub async fn payment_create(
            &self,
            params: PaymentCreateParams,
        ) -> Result<Versioned<PaymentRecord>, Error> {
            self.call::<PaymentCreate>(params).await
        }
        pub async fn payment_update(
            &self,
            params: PaymentUpdateParams,
        ) -> Result<Versioned<PaymentRecord>, Error> {
            self.call::<PaymentUpdate>(params).await
        }
        pub async fn payment_remove(&self, params: RemoveParams) -> Result<RemoveResult, Error> {
            self.call::<PaymentRemove>(params).await
        }
    };
}
#[cfg(any(feature = "reqwest", feature = "cyper"))]
mod auth;
mod domain;
mod rpc;
mod wire;

pub use domain::*;
pub use rpc::*;
pub use wire::{Conflict, Error, RpcCode, RpcError};

#[cfg(any(feature = "reqwest", feature = "cyper"))]
#[macro_use]
mod socket;
#[cfg(feature = "cyper")]
pub mod cyper_client;
#[cfg(feature = "reqwest")]
pub mod reqwest_client;
#[cfg(feature = "cyper")]
pub use cyper_client::Client as CyperClient;
#[cfg(feature = "reqwest")]
pub use reqwest_client::Client as ReqwestClient;

#[cfg(any(feature = "reqwest", feature = "cyper"))]
mod sse;
