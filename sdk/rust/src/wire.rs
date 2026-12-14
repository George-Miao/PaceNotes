use std::fmt;

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;
use url::Url;

use crate::{Method, TripChange};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RpcCode {
    InvalidParams,
    Forbidden,
    NotFound,
    Conflict,
    RateLimit,
    ProviderUnavailable,
    Other(i32),
}

impl From<i32> for RpcCode {
    fn from(code: i32) -> Self {
        match code {
            -32602 => Self::InvalidParams,
            -32003 => Self::Forbidden,
            -32004 => Self::NotFound,
            -32009 => Self::Conflict,
            -32029 => Self::RateLimit,
            -32052 => Self::ProviderUnavailable,
            other => Self::Other(other),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RpcError {
    pub code: i32,
    pub message: String,
    #[serde(default)]
    pub data: Option<Value>,
}

/// The conflict payload includes the server's current saved record, or null after deletion.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Conflict<T> {
    pub current: Option<T>,
    pub version: Option<String>,
}

impl RpcError {
    pub fn kind(&self) -> RpcCode {
        self.code.into()
    }

    /// Decode the conflict's current record as the affected method's record type.
    pub fn conflict<T: DeserializeOwned>(&self) -> Result<Option<Conflict<T>>, serde_json::Error> {
        if self.kind() != RpcCode::Conflict {
            return Ok(None);
        }
        self.data.clone().map(serde_json::from_value).transpose()
    }
}

#[derive(Debug)]
pub enum Error {
    Configuration(&'static str),
    Transport(&'static str),
    HttpStatus(u16),
    Protocol(&'static str),
    Codec(serde_json::Error),
    Rpc(RpcError),
    Disconnected,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Configuration(reason) => write!(f, "invalid client configuration: {reason}"),
            Self::Transport(reason) => write!(f, "transport failure: {reason}"),
            Self::HttpStatus(status) => write!(f, "HTTP status {status}"),
            Self::Protocol(reason) => write!(f, "invalid JSON-RPC response: {reason}"),
            Self::Codec(source) => write!(f, "JSON encoding error: {source}"),
            Self::Rpc(error) => write!(f, "JSON-RPC error {}: {}", error.code, error.message),
            Self::Disconnected => f.write_str("event stream ended"),
        }
    }
}
impl std::error::Error for Error {}
impl From<serde_json::Error> for Error {
    fn from(error: serde_json::Error) -> Self {
        Self::Codec(error)
    }
}

#[derive(Serialize)]
struct Request<'a, P: Serialize> {
    jsonrpc: &'static str,
    id: u64,
    method: &'static str,
    params: &'a P,
}

pub(crate) fn request<M: Method>(id: u64, params: &M::Params) -> Result<Vec<u8>, Error> {
    Ok(serde_json::to_vec(&Request {
        jsonrpc: "2.0",
        id,
        method: M::NAME,
        params,
    })?)
}

#[derive(Deserialize)]
struct Response<'a, T> {
    jsonrpc: &'a str,
    id: u64,
    result: Option<T>,
    error: Option<RpcError>,
}

pub(crate) fn response<T: DeserializeOwned>(id: u64, body: &[u8]) -> Result<T, Error> {
    let decoded: Response<'_, T> = serde_json::from_slice(body)?;
    if decoded.jsonrpc != "2.0" || decoded.id != id {
        return Err(Error::Protocol("JSON-RPC version or request ID mismatch"));
    }
    if let Some(error) = decoded.error {
        if decoded.result.is_some() {
            return Err(Error::Protocol("response has both a result and an error"));
        }
        return Err(Error::Rpc(error));
    }
    decoded
        .result
        .ok_or(Error::Protocol("response has no result"))
}

#[derive(Deserialize)]
struct NoticeHint<'a> {
    method: Option<&'a str>,
}

pub(crate) fn is_notice(body: &[u8]) -> Result<bool, Error> {
    let hint: NoticeHint<'_> = serde_json::from_slice(body)?;
    Ok(hint.method.is_some())
}

#[derive(Deserialize)]
struct Notice<'a> {
    jsonrpc: &'a str,
    method: &'a str,
    params: TripChange,
}

pub(crate) fn notice(body: &[u8]) -> Result<TripChange, Error> {
    let notice: Notice<'_> = serde_json::from_slice(body)?;
    if notice.jsonrpc != "2.0" || notice.method != "trip.changed" {
        return Err(Error::Protocol("unexpected WebSocket notification"));
    }
    Ok(notice.params)
}

pub(crate) struct Endpoints {
    pub rpc: Url,
    pub events: Url,
    pub ws: Url,
}

impl Endpoints {
    pub fn new(base: &str) -> Result<Self, Error> {
        let root = Url::parse(base).map_err(|_| Error::Configuration("base URL is invalid"))?;
        if !matches!(root.scheme(), "http" | "https")
            || root.host_str().is_none()
            || root.path() != "/"
            || !root.username().is_empty()
            || root.password().is_some()
            || root.query().is_some()
            || root.fragment().is_some()
        {
            return Err(Error::Configuration(
                "base URL must be an HTTP origin without credentials",
            ));
        }
        let rpc = root
            .join("/api/v1/rpc")
            .map_err(|_| Error::Configuration("RPC URL is invalid"))?;
        let events = root
            .join("/api/v1/events")
            .map_err(|_| Error::Configuration("events URL is invalid"))?;
        let mut ws = root
            .join("/api/v1/ws")
            .map_err(|_| Error::Configuration("WebSocket URL is invalid"))?;
        let scheme = if root.scheme() == "https" {
            "wss"
        } else {
            "ws"
        };
        ws.set_scheme(scheme)
            .map_err(|_| Error::Configuration("WebSocket URL is invalid"))?;
        Ok(Self { rpc, events, ws })
    }

    pub(crate) fn require_secure(&self) -> Result<(), Error> {
        if self.rpc.scheme() == "https"
            || matches!(
                self.rpc.host_str(),
                Some("localhost" | "127.0.0.1" | "[::1]")
            )
        {
            Ok(())
        } else {
            Err(Error::Configuration(
                "credentials require HTTPS except on loopback",
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        AlternativeChange, AlternativesUpdate, AlternativesUpdateParams, ItemCreate,
        ItemCreateParams, OnRoute, OptionSelection, PlaceReference, ReadResult, TimeChoice,
        TripCreate, TripCreateParams,
    };

    #[test]
    fn full_request_uses_named_wire_fields() {
        let params = TripCreateParams {
            idempotency_key: "create-trip-example-01".into(),
            title: Some("April".into()),
            start_date: "2026-04-01".into(),
            end_date: "2026-04-04".into(),
            destination: PlaceReference {
                place_id: "abc".into(),
            },
            time_zone: Some("Europe/Paris".into()),
        };
        let actual: Value =
            serde_json::from_slice(&request::<TripCreate>(7, &params).unwrap()).unwrap();
        assert_eq!(
            actual,
            serde_json::json!({
                "jsonrpc": "2.0", "id": 7, "method": "trip.create", "params": {
                    "idempotencyKey": "create-trip-example-01", "title": "April", "startDate": "2026-04-01",
                    "endDate": "2026-04-04", "destination": {"placeId": "abc"}, "timeZone": "Europe/Paris"
                }
            })
        );
    }

    #[test]
    fn option_placement_keeps_fractional_order_and_lodging_off_the_shared_item() {
        let body = serde_json::json!({
            "jsonrpc": "2.0", "id": 4,
            "result": {
                "kind": "alternatives", "version": "a".repeat(64), "order": ["hotel"],
                "items": {
                    "hotel": {
                        "id": "hotel", "type": "lodging", "title": "Inn", "details": "",
                        "dayId": null, "startTime": null, "durationMinutes": 0,
                        "place": null, "reservation": null, "lodging": null, "transport": null,
                        "travelMode": "WALKING"
                    }
                },
                "choices": [{
                    "id": "train", "name": "Train", "dayId": "2026-11-01",
                    "parentOptionId": null, "selectedId": "early",
                    "options": [
                        {"id": "early", "name": "Early", "note": "", "placements": []},
                        {"id": "late", "name": "Late", "note": "", "placements": []}
                    ]
                }, {
                    "id": "stay", "name": "Overnight", "dayId": "2026-11-01",
                    "parentOptionId": "late", "selectedId": "skip",
                    "options": [
                        {"id": "skip", "name": "Day trip", "note": "", "placements": []},
                        {"id": "night", "name": "Stay", "note": "Near station", "placements": [{
                            "itemId": "hotel", "dayId": "2026-11-01", "startTime": "01:30",
                            "timeChoice": "later", "durationMinutes": 30, "position": 0.5,
                            "travelMode": "TRANSIT", "lodging": {
                                "startDate": "2026-11-01", "endDate": "2026-11-02",
                                "leaveTimes": {"2026-11-02": "08:00"}
                            }
                        }]}
                    ]
                }]
            }
        });
        let result = response::<ReadResult>(4, &serde_json::to_vec(&body).unwrap()).unwrap();
        let ReadResult::Alternatives(routes) = result else {
            panic!("expected alternatives");
        };
        let choice = &routes.choices[1];
        assert_eq!(choice.parent_option_id.as_deref(), Some("late"));
        assert!(choice.options[0].placements.is_empty());
        let stay = &choice.options[1].placements[0];
        assert_eq!(stay.position, 0.5);
        assert_eq!(stay.time_choice, Some(TimeChoice::Later));
        assert_eq!(
            stay.lodging.as_ref().unwrap().leave_times["2026-11-02"],
            "08:00"
        );
        assert!(routes.items[&stay.item_id].item.day_id.is_none());
    }

    #[test]
    fn placing_a_new_item_scopes_the_request_not_the_shared_record() {
        let item = serde_json::json!({
            "id": "stop", "type": "note", "title": "Coffee", "details": "",
            "dayId": "2026-04-01", "startTime": null, "durationMinutes": 20,
            "place": null, "reservation": null, "lodging": null, "transport": null,
            "travelMode": "WALKING"
        });
        let params = OnRoute::from(ItemCreateParams {
            idempotency_key: "coffee-stop-example".into(),
            item: Deserialize::deserialize(&item).unwrap(),
            time_choice: None,
        })
        .displayed(OptionSelection::from([
            ("train".into(), "late".into()),
            ("stop".into(), "long".into()),
        ]))
        .in_option("long");
        let body: Value =
            serde_json::from_slice(&request::<ItemCreate>(1, &params).unwrap()).unwrap();
        assert_eq!(
            body["params"],
            serde_json::json!({
                "idempotencyKey": "coffee-stop-example",
                "item": item,
                "displayed": {"train": "late", "stop": "long"},
                "optionId": "long"
            })
        );
    }

    #[test]
    fn assigning_a_link_omits_the_independent_copy_and_inbox_fields() {
        let params = AlternativesUpdateParams {
            expected: "a".repeat(64),
            change: AlternativeChange::Assign {
                option_id: "late".into(),
                item_id: "hotel".into(),
                from_option_id: Some("early".into()),
                new_id: None,
                day_id: None,
                time_choice: None,
            },
        };
        let body: Value =
            serde_json::from_slice(&request::<AlternativesUpdate>(3, &params).unwrap()).unwrap();
        assert_eq!(body["method"], "alternatives.update");
        assert_eq!(
            body["params"]["change"],
            serde_json::json!({
                "kind": "assign", "optionId": "late", "itemId": "hotel", "fromOptionId": "early"
            })
        );
    }

    #[test]
    fn conflict_keeps_current_record_and_version() {
        let version = "a".repeat(64);
        let body = format!(
            r#"{{"jsonrpc":"2.0","id":3,"error":{{"code":-32009,"message":"Conflict","data":{{"current":{{"id":"a"}},"version":"{version}"}}}}}}"#
        );
        let error = response::<Value>(3, body.as_bytes()).unwrap_err();
        let Error::Rpc(error) = error else {
            panic!("expected structured RPC error")
        };
        assert_eq!(error.kind(), RpcCode::Conflict);
        let conflict = error.conflict::<Value>().unwrap().unwrap();
        assert_eq!(conflict.current.unwrap()["id"], "a");
        assert_eq!(conflict.version.as_deref(), Some(version.as_str()));
    }
}
