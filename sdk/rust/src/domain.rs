use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

macro_rules! wire_enum {
    ($name:ident, $rename:literal, {$($variant:ident $(=> $wire:literal)?),+ $(,)?}) => {
        #[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
        #[serde(rename_all = $rename)]
        pub enum $name {
            $($(#[serde(rename = $wire)])? $variant),+
        }
    };
}

wire_enum!(ItemType, "lowercase", { Place, Note, Reservation, Lodging, Transport });
wire_enum!(TravelMode, "SCREAMING_SNAKE_CASE", { Driving, Transit, Walking });
wire_enum!(TransportMode, "lowercase", { Plane, Train, Bus, Ferry, Custom });
wire_enum!(TripLanguage, "lowercase", { En, ZhCn => "zh-CN", ZhTw => "zh-TW", Ja, De, Es, Fr, It });
wire_enum!(DistanceUnit, "lowercase", { Metric, Imperial });
wire_enum!(TimeChoice, "lowercase", { Earlier, Later });
wire_enum!(GohanVerdict, "lowercase", { Must, Ok, Filler, Bad });
wire_enum!(ExpenseCategory, "lowercase", { Food, Transport, Lodging, Activities, Shopping, Fees, Other });

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceReference {
    pub place_id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceMatch {
    pub place_id: String,
    pub display_name: String,
    pub formatted_address: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GohanRestaurant {
    pub id: String,
    pub name: String,
    pub address: Option<String>,
    pub area: Option<String>,
    pub prefecture: Option<String>,
    pub genre: Option<String>,
    pub lat: f64,
    pub lng: f64,
    pub place_id: Option<String>,
    pub google_rating: Option<f64>,
    pub google_review_count: Option<u64>,
    pub tabelog_rating: Option<f64>,
    pub tabelog_review_count: Option<u64>,
    pub tabelog_url: Option<String>,
    pub verdict: Option<GohanVerdict>,
    pub review_count: u64,
    pub wanted: bool,
    pub url: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GohanMatch {
    #[serde(flatten)]
    pub restaurant: GohanRestaurant,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub distance_meters: Option<u32>,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GohanReview {
    pub id: String,
    pub author: String,
    pub mine: bool,
    pub verdict: Option<GohanVerdict>,
    pub body: String,
    pub created_at: i64,
    pub photos: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GohanDetail {
    #[serde(flatten)]
    pub restaurant: GohanRestaurant,

    pub can_edit: bool,
    pub reviews: Vec<GohanReview>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Reservation {
    pub provider: String,
    pub confirmation: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lodging {
    pub start_date: String,
    pub end_date: String,
    pub leave_times: BTreeMap<String, String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transport {
    pub from: Option<PlaceReference>,
    pub to: Option<PlaceReference>,
    pub mode: TransportMode,
    pub custom_mode: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemInput {
    pub id: String,
    #[serde(rename = "type")]
    pub item_type: ItemType,
    pub title: String,
    pub details: String,
    pub day_id: Option<String>,
    pub start_time: Option<String>,
    pub duration_minutes: u32,
    pub place: Option<PlaceReference>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub gohan_url: Option<String>,

    pub reservation: Option<Reservation>,
    pub lodging: Option<Lodging>,
    pub transport: Option<Transport>,
    pub travel_mode: TravelMode,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemRecord {
    #[serde(flatten)]
    pub item: ItemInput,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time_choice: Option<TimeChoice>,
}

/// Choice ID to displayed option ID, including any nested choices.
pub type OptionSelection = BTreeMap<String, String>;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Placement {
    pub item_id: String,
    pub day_id: String,
    pub start_time: Option<String>,
    pub time_choice: Option<TimeChoice>,
    pub duration_minutes: u32,
    pub travel_mode: TravelMode,
    pub lodging: Option<Lodging>,
    pub position: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TripOption {
    pub id: String,
    pub name: String,
    pub note: String,
    pub placements: Vec<Placement>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TripChoice {
    pub id: String,
    pub name: String,
    pub day_id: String,
    pub parent_option_id: Option<String>,
    pub selected_id: String,
    pub options: Vec<TripOption>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct AlternativesRead {
    pub choices: Vec<TripChoice>,
    pub items: BTreeMap<String, ItemRecord>,
    pub order: Vec<String>,
    pub version: String,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum AlternativeChange {
    Create {
        id: String,
        name: String,
        day_id: String,

        #[serde(skip_serializing_if = "Option::is_none")]
        parent_option_id: Option<String>,

        option_id: String,
        option_name: String,
        item_ids: Vec<String>,
    },
    AddOption {
        choice_id: String,
        option_id: String,
        name: String,

        #[serde(skip_serializing_if = "Option::is_none")]
        note: Option<String>,

        #[serde(skip_serializing_if = "Option::is_none")]
        copy_from_id: Option<String>,
    },
    EditChoice {
        choice_id: String,
        name: String,
    },
    EditOption {
        option_id: String,
        name: String,
        note: String,
    },
    Select {
        option_id: String,
    },
    Assign {
        option_id: String,
        item_id: String,

        #[serde(skip_serializing_if = "Option::is_none")]
        from_option_id: Option<String>,

        #[serde(skip_serializing_if = "Option::is_none")]
        new_id: Option<String>,

        #[serde(skip_serializing_if = "Option::is_none")]
        day_id: Option<String>,

        #[serde(skip_serializing_if = "Option::is_none")]
        time_choice: Option<TimeChoice>,
    },
    Remove {
        option_id: String,
        item_id: String,
    },
    RemoveOption {
        option_id: String,
    },
    Collapse {
        choice_id: String,
    },
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_time: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_minutes: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub place: Option<Option<PlaceReference>>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub gohan_url: Option<Option<String>>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub reservation: Option<Option<Reservation>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lodging: Option<Option<Lodging>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transport: Option<Option<Transport>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub travel_mode: Option<TravelMode>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TripPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub destination: Option<PlaceReference>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_zone: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trip_language: Option<Option<TripLanguage>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub distance_unit: Option<DistanceUnit>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_travel_mode: Option<TravelMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub calendar_start_hour: Option<u8>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TripRecord {
    pub id: String,
    pub title: String,
    pub start_date: String,
    pub end_date: String,
    pub time_zone: String,
    pub destination: PlaceReference,
    pub trip_language: Option<TripLanguage>,
    pub distance_unit: DistanceUnit,
    pub default_travel_mode: TravelMode,
    pub calendar_start_hour: u8,
    pub currency: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TripDay {
    pub id: String,
    pub date: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Tripmate {
    pub id: String,
    pub name: String,
    pub color: String,
    pub archived: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Split {
    Payer,
    Equal {
        #[serde(rename = "friendIds")]
        friend_ids: Vec<String>,
    },
    Exact {
        shares: BTreeMap<String, i64>,
    },
    Mixed {
        #[serde(rename = "friendIds")]
        friend_ids: Vec<String>,
        shares: BTreeMap<String, i64>,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Conversion {
    pub amount_minor: i64,
    pub rate: f64,
    pub requested_date: Option<String>,
    pub observed_date: String,
    pub source: String,
    pub stale: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpenseInput {
    pub id: String,
    pub description: String,
    pub category: ExpenseCategory,
    pub amount_minor: i64,
    pub currency: String,
    pub payer_id: String,
    pub split: Split,
    pub item_id: Option<String>,
    pub date: Option<String>,
    pub follows_item_date: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ExpenseRecord {
    #[serde(flatten)]
    pub expense: ExpenseInput,
    pub conversion: Conversion,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentInput {
    pub id: String,
    pub from_id: String,
    pub to_id: String,
    pub amount_minor: i64,
    pub currency: String,
    pub note: String,
    pub paid_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PaymentRecord {
    #[serde(flatten)]
    pub payment: PaymentInput,
    pub conversion: Conversion,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Snapshot {
    #[serde(flatten)]
    pub trip: TripRecord,
    pub days: Vec<TripDay>,
    pub order: Vec<String>,
    pub items: BTreeMap<String, ItemRecord>,
    pub friends: BTreeMap<String, Tripmate>,
    pub expenses: BTreeMap<String, ExpenseRecord>,
    pub settlements: BTreeMap<String, PaymentRecord>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RecordVersions {
    pub trip: String,
    pub order: String,
    pub items: BTreeMap<String, String>,
    pub tripmates: BTreeMap<String, String>,
    pub expenses: BTreeMap<String, String>,
    pub payments: BTreeMap<String, String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Versioned<T> {
    pub record: T,
    pub version: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ReadSelector {
    Snapshot,
    Alternatives,
    Items {
        #[serde(rename = "dayId", skip_serializing_if = "Option::is_none")]
        day_id: Option<Option<String>>,
        #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
        item_type: Option<ItemType>,
        #[serde(skip_serializing_if = "Option::is_none")]
        limit: Option<u32>,
        #[serde(skip_serializing_if = "Option::is_none")]
        cursor: Option<String>,
    },
    Item {
        id: String,
    },
    Tripmates {
        #[serde(skip_serializing_if = "Option::is_none")]
        limit: Option<u32>,
        #[serde(skip_serializing_if = "Option::is_none")]
        cursor: Option<String>,
    },
    Tripmate {
        id: String,
    },
    Expenses {
        #[serde(skip_serializing_if = "Option::is_none")]
        date: Option<Option<String>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        limit: Option<u32>,
        #[serde(skip_serializing_if = "Option::is_none")]
        cursor: Option<String>,
    },
    Expense {
        id: String,
    },
    Payments {
        #[serde(skip_serializing_if = "Option::is_none")]
        limit: Option<u32>,
        #[serde(skip_serializing_if = "Option::is_none")]
        cursor: Option<String>,
    },
    Payment {
        id: String,
    },
    Finance,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ReadResult {
    Snapshot {
        snapshot: Snapshot,
        versions: RecordVersions,
    },
    Alternatives(AlternativesRead),
    Items {
        records: Vec<Versioned<ItemRecord>>,
        #[serde(rename = "nextCursor")]
        next_cursor: Option<String>,
    },
    Item {
        record: ItemRecord,
        version: String,
    },
    Tripmates {
        records: Vec<Versioned<Tripmate>>,
        #[serde(rename = "nextCursor")]
        next_cursor: Option<String>,
    },
    Tripmate {
        record: Tripmate,
        version: String,
    },
    Expenses {
        records: Vec<Versioned<ExpenseRecord>>,
        #[serde(rename = "nextCursor")]
        next_cursor: Option<String>,
    },
    Expense {
        record: ExpenseRecord,
        version: String,
    },
    Payments {
        records: Vec<Versioned<PaymentRecord>>,
        #[serde(rename = "nextCursor")]
        next_cursor: Option<String>,
    },
    Payment {
        record: PaymentRecord,
        version: String,
    },
    Finance {
        currency: String,
        balances: BTreeMap<String, i64>,
        suggestions: Vec<PaymentSuggestion>,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentSuggestion {
    pub from_id: String,
    pub to_id: String,
    pub amount_minor: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TripChange {
    pub trip: bool,
    pub order: bool,

    #[serde(default)]
    pub alternatives: bool,

    pub items: Vec<String>,
    pub tripmates: Vec<String>,
    pub expenses: Vec<String>,
    pub payments: Vec<String>,
}
