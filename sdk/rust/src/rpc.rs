use serde::{Deserialize, Serialize, de::DeserializeOwned};

use crate::domain::*;

pub trait Method {
    type Params: Serialize;
    type Result: DeserializeOwned;
    const NAME: &'static str;
}

macro_rules! method {
    ($marker:ident, $name:literal, $params:ty, $result:ty) => {
        pub struct $marker;
        impl Method for $marker {
            type Params = $params;
            type Result = $result;
            const NAME: &'static str = $name;
        }
    };
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TripCreateParams {
    pub idempotency_key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub start_date: String,
    pub end_date: String,
    pub destination: PlaceReference,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_zone: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TripCreateResult {
    pub id: String,
    pub url: String,
}
method!(
    TripCreate,
    "trip.create",
    TripCreateParams,
    TripCreateResult
);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PlaceSearchParams {
    pub query: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub language: Option<TripLanguage>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PlaceSearchResult {
    pub places: Vec<PlaceMatch>,
}
method!(
    PlaceSearch,
    "place.search",
    PlaceSearchParams,
    PlaceSearchResult
);

#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
pub struct GohanFilters {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub query: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub genre: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub verdict: Option<GohanVerdict>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub wanted: Option<bool>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<u32>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GohanCenter {
    pub lat: f64,
    pub lng: f64,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub radius_meters: Option<u32>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GohanSearchParams {
    #[serde(flatten)]
    pub filters: GohanFilters,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub place_id: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub near: Option<GohanCenter>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GohanSearchResult {
    pub places: Vec<GohanMatch>,
    pub next_cursor: Option<String>,
}
method!(
    GohanSearch,
    "gohan.search",
    GohanSearchParams,
    GohanSearchResult
);

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GohanNearItemParams {
    pub item_id: String,

    #[serde(flatten)]
    pub filters: GohanFilters,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub radius_meters: Option<u32>,
}
method!(
    GohanNearItem,
    "gohan.nearItem",
    OnRoute<GohanNearItemParams>,
    GohanSearchResult
);

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub struct GohanGetParams {
    pub id: String,
}
method!(GohanGet, "gohan.get", GohanGetParams, GohanDetail);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GohanAddParams {
    pub place_id: String,
    pub name: String,
    pub lat: f64,
    pub lng: f64,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub genre: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub tabelog_url: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct GohanAddResult {
    pub restaurant: GohanDetail,
    pub created: bool,
}
method!(GohanAdd, "gohan.add", GohanAddParams, GohanAddResult);

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub struct GohanSetWantedParams {
    pub id: String,
    pub wanted: bool,
}
method!(
    GohanSetWanted,
    "gohan.setWanted",
    GohanSetWantedParams,
    GohanDetail
);

/// A route-specific request. Passing the original params directly uses the selected route.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnRoute<P> {
    #[serde(flatten)]
    params: P,

    #[serde(skip_serializing_if = "Option::is_none")]
    displayed: Option<OptionSelection>,

    #[serde(skip_serializing_if = "Option::is_none")]
    option_id: Option<String>,
}

impl<P> From<P> for OnRoute<P> {
    fn from(params: P) -> Self {
        Self {
            params,
            displayed: None,
            option_id: None,
        }
    }
}

impl<P> OnRoute<P> {
    /// Read or edit these schedules without changing the trip's shared selection.
    pub fn displayed(mut self, displayed: OptionSelection) -> Self {
        self.displayed = Some(displayed);
        self
    }
}

impl OnRoute<ItemCreateParams> {
    /// Place the new item in this option rather than on the common itinerary.
    pub fn in_option(mut self, option_id: impl Into<String>) -> Self {
        self.option_id = Some(option_id.into());
        self
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TripReadParams {
    pub select: ReadSelector,
}
method!(TripRead, "trip.read", OnRoute<TripReadParams>, ReadResult);

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub struct AlternativesUpdateParams {
    pub expected: String,
    pub change: AlternativeChange,
}
method!(
    AlternativesUpdate,
    "alternatives.update",
    AlternativesUpdateParams,
    AlternativesRead
);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TripUpdateParams {
    pub expected: String,
    pub patch: TripPatch,
}
method!(
    TripUpdate,
    "trip.update",
    TripUpdateParams,
    Versioned<TripRecord>
);

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TripSetDatesParams {
    pub expected: String,
    pub start_date: String,
    pub end_date: String,
}
method!(
    TripSetDates,
    "trip.setDates",
    TripSetDatesParams,
    Versioned<TripRecord>
);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TripChangeCurrencyParams {
    pub expected: String,
    pub currency: String,
}
method!(
    TripChangeCurrency,
    "trip.changeCurrency",
    TripChangeCurrencyParams,
    Versioned<TripRecord>
);

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemCreateParams {
    pub idempotency_key: String,
    pub item: ItemInput,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_choice: Option<TimeChoice>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemResult {
    pub record: ItemRecord,
    pub version: String,
    #[serde(default)]
    pub order_version: Option<String>,
}
method!(
    ItemCreate,
    "item.create",
    OnRoute<ItemCreateParams>,
    ItemResult
);

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemUpdateParams {
    pub id: String,
    pub expected: String,
    pub patch: ItemPatch,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_choice: Option<TimeChoice>,
}
method!(
    ItemUpdate,
    "item.update",
    OnRoute<ItemUpdateParams>,
    ItemResult
);

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemMoveParams {
    pub id: String,
    pub expected: String,
    pub order_expected: String,
    pub day_id: Option<String>,
    pub start_time: Option<String>,
    pub before_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_choice: Option<TimeChoice>,
}
method!(ItemMove, "item.move", OnRoute<ItemMoveParams>, ItemResult);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ItemReorderParams {
    pub expected: String,
    pub order: Vec<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ItemReorderResult {
    pub order: Vec<String>,
    pub version: String,
}
method!(
    ItemReorder,
    "item.reorder",
    OnRoute<ItemReorderParams>,
    ItemReorderResult
);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ItemRemoveParams {
    pub id: String,
    pub expected: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemRemoveResult {
    pub removed: bool,
    pub order_version: String,
}
method!(
    ItemRemove,
    "item.remove",
    OnRoute<ItemRemoveParams>,
    ItemRemoveResult
);

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TripmateCreateParams {
    pub idempotency_key: String,
    pub id: String,
    pub name: String,
    pub color: String,
}
method!(
    TripmateCreate,
    "tripmate.create",
    TripmateCreateParams,
    Versioned<Tripmate>
);

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct TripmatePatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archived: Option<bool>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TripmateUpdateParams {
    pub id: String,
    pub expected: String,
    pub patch: TripmatePatch,
}
method!(
    TripmateUpdate,
    "tripmate.update",
    TripmateUpdateParams,
    Versioned<Tripmate>
);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RemoveParams {
    pub id: String,
    pub expected: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RemoveResult {
    pub removed: bool,
}
method!(
    TripmateRemove,
    "tripmate.remove",
    RemoveParams,
    RemoveResult
);

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpenseCreateParams {
    pub idempotency_key: String,
    pub expense: ExpenseInput,
}
method!(
    ExpenseCreate,
    "expense.create",
    OnRoute<ExpenseCreateParams>,
    Versioned<ExpenseRecord>
);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ExpenseUpdateParams {
    pub expected: String,
    pub expense: ExpenseInput,
}
method!(
    ExpenseUpdate,
    "expense.update",
    OnRoute<ExpenseUpdateParams>,
    Versioned<ExpenseRecord>
);
method!(ExpenseRemove, "expense.remove", RemoveParams, RemoveResult);

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentCreateParams {
    pub idempotency_key: String,
    pub payment: PaymentInput,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub acknowledge_overpayment: Option<bool>,
}
method!(
    PaymentCreate,
    "payment.create",
    PaymentCreateParams,
    Versioned<PaymentRecord>
);

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentUpdateParams {
    pub expected: String,
    pub payment: PaymentInput,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub acknowledge_overpayment: Option<bool>,
}
method!(
    PaymentUpdate,
    "payment.update",
    PaymentUpdateParams,
    Versioned<PaymentRecord>
);
method!(PaymentRemove, "payment.remove", RemoveParams, RemoveResult);
