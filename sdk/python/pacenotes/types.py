"""PaceNotes v1 JSON values. Dates and times are wire-format strings."""

from __future__ import annotations

from typing import Literal, NotRequired, TypedDict

Method = Literal[
    "trip.create", "place.search", "trip.read", "trip.update", "trip.setDates",
    "trip.changeCurrency", "alternatives.update", "item.create", "item.update", "item.move",
    "item.reorder", "item.remove", "tripmate.create", "tripmate.update",
    "tripmate.remove", "expense.create", "expense.update", "expense.remove",
    "payment.create", "payment.update", "payment.remove",
    "gohan.search", "gohan.nearItem", "gohan.get", "gohan.add",
    "gohan.setWanted",
]


class PlaceReference(TypedDict):
    placeId: str


class PlaceSearchParams(TypedDict):
    query: str
    language: NotRequired[str]


class PlaceSearchHit(TypedDict):
    placeId: str
    displayName: str
    formattedAddress: str | None


class PlaceSearchResult(TypedDict):
    places: list[PlaceSearchHit]


class TripCreateParams(TypedDict):
    idempotencyKey: str
    startDate: str
    endDate: str
    destination: PlaceReference
    title: NotRequired[str]
    timeZone: NotRequired[str]


class TripCreateResult(TypedDict):
    id: str
    url: str


class TripRecord(TypedDict):
    id: str
    title: str
    startDate: str
    endDate: str
    timeZone: str
    destination: PlaceReference
    tripLanguage: str | None
    distanceUnit: Literal["metric", "imperial"]
    defaultTravelMode: Literal["DRIVING", "TRANSIT", "WALKING"]
    calendarStartHour: int
    currency: str | None


class TripPatch(TypedDict, total=False):
    title: str
    destination: PlaceReference
    timeZone: str
    tripLanguage: str | None
    distanceUnit: Literal["metric", "imperial"]
    defaultTravelMode: Literal["DRIVING", "TRANSIT", "WALKING"]
    calendarStartHour: int


class TripUpdateParams(TypedDict):
    expected: str
    patch: TripPatch


class TripSetDatesParams(TypedDict):
    expected: str
    startDate: str
    endDate: str


class TripChangeCurrencyParams(TypedDict):
    expected: str
    currency: str


class TripResult(TypedDict):
    record: TripRecord
    version: str


class Reservation(TypedDict):
    provider: str
    confirmation: str


class Lodging(TypedDict):
    startDate: str
    endDate: str
    leaveTimes: dict[str, str]


Transport = TypedDict(
    "Transport",
    {
        "from": PlaceReference | None,
        "to": PlaceReference | None,
        "mode": Literal["plane", "train", "bus", "ferry", "custom"],
        "customMode": str,
    },
)


class ItemInput(TypedDict):
    id: str
    type: Literal["place", "note", "reservation", "lodging", "transport"]
    title: str
    details: str
    dayId: str | None
    startTime: str | None
    durationMinutes: int
    place: PlaceReference | None
    gohanUrl: NotRequired[str | None]
    reservation: Reservation | None
    lodging: Lodging | None
    transport: Transport | None
    travelMode: Literal["DRIVING", "TRANSIT", "WALKING"]


class StoredItem(ItemInput):
    timeChoice: NotRequired[Literal["earlier", "later"] | None]


class ItemPatch(TypedDict, total=False):
    title: str
    details: str
    startTime: str | None
    durationMinutes: int
    place: PlaceReference | None
    gohanUrl: str | None
    reservation: Reservation | None
    lodging: Lodging | None
    transport: Transport | None
    travelMode: Literal["DRIVING", "TRANSIT", "WALKING"]


OptionSelection = dict[str, str]
GohanVerdict = Literal["must", "ok", "filler", "bad"]


class GohanFilters(TypedDict, total=False):
    query: str
    genre: str
    verdict: GohanVerdict
    wanted: bool
    limit: int
    cursor: str


class GohanCenter(TypedDict):
    lat: float
    lng: float
    radiusMeters: NotRequired[int]


class GohanSearchParams(GohanFilters, total=False):
    placeId: str
    near: GohanCenter


class GohanNearItemParams(GohanFilters):
    itemId: str
    displayed: NotRequired[OptionSelection]
    radiusMeters: NotRequired[int]


class GohanRestaurant(TypedDict):
    id: str
    name: str
    address: str | None
    area: str | None
    prefecture: str | None
    genre: str | None
    lat: float
    lng: float
    placeId: str | None
    googleRating: float | None
    googleReviewCount: int | None
    tabelogRating: float | None
    tabelogReviewCount: int | None
    tabelogUrl: str | None
    verdict: GohanVerdict | None
    reviewCount: int
    wanted: bool
    url: str


class GohanMatch(GohanRestaurant):
    distanceMeters: NotRequired[int]


class GohanSearchResult(TypedDict):
    places: list[GohanMatch]
    nextCursor: str | None


class GohanReview(TypedDict):
    id: str
    author: str
    mine: bool
    verdict: GohanVerdict | None
    body: str
    createdAt: int
    photos: list[str]


class GohanDetail(GohanRestaurant):
    canEdit: bool
    reviews: list[GohanReview]


class GohanGetParams(TypedDict):
    id: str


class GohanAddParams(TypedDict):
    placeId: str
    name: str
    lat: float
    lng: float
    genre: NotRequired[str]
    tabelogUrl: NotRequired[str]


class GohanAddResult(TypedDict):
    restaurant: GohanDetail
    created: bool


class GohanSetWantedParams(TypedDict):
    id: str
    wanted: bool


class Placement(TypedDict):
    itemId: str
    dayId: str
    startTime: str | None
    timeChoice: Literal["earlier", "later"] | None
    durationMinutes: int
    travelMode: Literal["DRIVING", "TRANSIT", "WALKING"]
    lodging: Lodging | None
    position: float


class TripOption(TypedDict):
    id: str
    name: str
    note: str
    placements: list[Placement]


class TripChoice(TypedDict):
    id: str
    name: str
    dayId: str
    parentOptionId: str | None
    selectedId: str
    options: list[TripOption]


class CreateChoice(TypedDict):
    kind: Literal["create"]
    id: str
    name: str
    dayId: str
    parentOptionId: NotRequired[str]
    optionId: str
    optionName: str
    itemIds: list[str]


class AddOption(TypedDict):
    kind: Literal["addOption"]
    choiceId: str
    optionId: str
    name: str
    note: NotRequired[str]
    copyFromId: NotRequired[str]


class EditChoice(TypedDict):
    kind: Literal["editChoice"]
    choiceId: str
    name: str


class EditOption(TypedDict):
    kind: Literal["editOption"]
    optionId: str
    name: str
    note: str


class SelectOption(TypedDict):
    kind: Literal["select"]
    optionId: str


class AssignItem(TypedDict):
    kind: Literal["assign"]
    optionId: str
    itemId: str
    fromOptionId: NotRequired[str]
    newId: NotRequired[str]
    dayId: NotRequired[str]
    timeChoice: NotRequired[Literal["earlier", "later"]]


class RemovePlacement(TypedDict):
    kind: Literal["remove"]
    optionId: str
    itemId: str


class RemoveOption(TypedDict):
    kind: Literal["removeOption"]
    optionId: str


class CollapseChoice(TypedDict):
    kind: Literal["collapse"]
    choiceId: str


AlternativeChange = (CreateChoice | AddOption | EditChoice | EditOption | SelectOption |
                     AssignItem | RemovePlacement | RemoveOption | CollapseChoice)


class AlternativesUpdateParams(TypedDict):
    expected: str
    change: AlternativeChange


class DisplayedParams(TypedDict):
    displayed: NotRequired[OptionSelection]


class ItemCreateParams(DisplayedParams):
    optionId: NotRequired[str]
    idempotencyKey: str
    item: ItemInput
    timeChoice: NotRequired[Literal["earlier", "later"]]


class ItemUpdateParams(DisplayedParams):
    id: str
    expected: str
    patch: ItemPatch
    timeChoice: NotRequired[Literal["earlier", "later"]]


class ItemMoveParams(DisplayedParams):
    id: str
    expected: str
    orderExpected: str
    dayId: str | None
    startTime: str | None
    beforeId: str | None
    timeChoice: NotRequired[Literal["earlier", "later"]]


class ItemReorderParams(DisplayedParams):
    expected: str
    order: list[str]


class IdExpectedParams(TypedDict):
    id: str
    expected: str


class ItemRemoveParams(IdExpectedParams, DisplayedParams):
    pass


class ItemResult(TypedDict):
    record: StoredItem
    version: str
    orderVersion: NotRequired[str]


class ItemReorderResult(TypedDict):
    order: list[str]
    version: str


class RemovedResult(TypedDict):
    removed: Literal[True]


class ItemRemovedResult(RemovedResult):
    orderVersion: str


class Tripmate(TypedDict):
    id: str
    name: str
    color: str
    archived: bool


class TripmateCreateParams(TypedDict):
    idempotencyKey: str
    id: str
    name: str
    color: str


class TripmatePatch(TypedDict, total=False):
    name: str
    color: str
    archived: bool


class TripmateUpdateParams(TypedDict):
    id: str
    expected: str
    patch: TripmatePatch


class TripmateResult(TypedDict):
    record: Tripmate
    version: str


class SplitPayer(TypedDict):
    kind: Literal["payer"]


class SplitEqual(TypedDict):
    kind: Literal["equal"]
    friendIds: list[str]


class SplitExact(TypedDict):
    kind: Literal["exact"]
    shares: dict[str, int]


class SplitMixed(TypedDict):
    kind: Literal["mixed"]
    friendIds: list[str]
    shares: dict[str, int]


Split = SplitPayer | SplitEqual | SplitExact | SplitMixed


class ExpenseInput(TypedDict):
    id: str
    description: str
    category: Literal["food", "transport", "lodging", "activities", "shopping", "fees", "other"]
    amountMinor: int
    currency: str
    payerId: str
    split: Split
    itemId: str | None
    date: str | None
    followsItemDate: bool


class Conversion(TypedDict):
    amountMinor: int
    rate: float
    requestedDate: str | None
    observedDate: str
    source: str
    stale: bool


class Expense(ExpenseInput):
    conversion: Conversion


class ExpenseCreateParams(DisplayedParams):
    idempotencyKey: str
    expense: ExpenseInput


class ExpenseUpdateParams(DisplayedParams):
    expected: str
    expense: ExpenseInput


class ExpenseResult(TypedDict):
    record: Expense
    version: str


class PaymentInput(TypedDict):
    id: str
    fromId: str
    toId: str
    amountMinor: int
    currency: str
    note: str
    paidAt: str


class Payment(PaymentInput):
    conversion: Conversion


class PaymentCreateParams(TypedDict):
    idempotencyKey: str
    payment: PaymentInput
    acknowledgeOverpayment: NotRequired[bool]


class PaymentUpdateParams(TypedDict):
    expected: str
    payment: PaymentInput
    acknowledgeOverpayment: NotRequired[bool]


class PaymentResult(TypedDict):
    record: Payment
    version: str


class PageSelector(TypedDict, total=False):
    limit: int
    cursor: str


class SnapshotSelector(TypedDict):
    kind: Literal["snapshot"]


class AlternativesSelector(TypedDict):
    kind: Literal["alternatives"]


class ItemsSelector(PageSelector):
    kind: Literal["items"]
    dayId: NotRequired[str | None]
    type: NotRequired[Literal["place", "note", "reservation", "lodging", "transport"]]


class ItemSelector(TypedDict):
    kind: Literal["item"]
    id: str


class TripmatesSelector(PageSelector):
    kind: Literal["tripmates"]


class TripmateSelector(TypedDict):
    kind: Literal["tripmate"]
    id: str


class ExpensesSelector(PageSelector):
    kind: Literal["expenses"]
    date: NotRequired[str | None]


class ExpenseSelector(TypedDict):
    kind: Literal["expense"]
    id: str


class PaymentsSelector(PageSelector):
    kind: Literal["payments"]


class PaymentSelector(TypedDict):
    kind: Literal["payment"]
    id: str


class FinanceSelector(TypedDict):
    kind: Literal["finance"]


ReadSelector = (SnapshotSelector | AlternativesSelector | ItemsSelector | ItemSelector |
                TripmatesSelector | TripmateSelector | ExpensesSelector | ExpenseSelector |
                PaymentsSelector | PaymentSelector | FinanceSelector)


class TripReadParams(DisplayedParams):
    select: ReadSelector


class Day(TypedDict):
    id: str
    date: str


class Snapshot(TripRecord):
    days: list[Day]
    order: list[str]
    items: dict[str, StoredItem]
    friends: dict[str, Tripmate]
    expenses: dict[str, Expense]
    settlements: dict[str, Payment]


class RecordVersions(TypedDict):
    trip: str
    order: str
    items: dict[str, str]
    tripmates: dict[str, str]
    expenses: dict[str, str]
    payments: dict[str, str]


class SnapshotRead(TypedDict):
    kind: Literal["snapshot"]
    snapshot: Snapshot
    versions: RecordVersions


class AlternativesRead(TypedDict):
    kind: Literal["alternatives"]
    choices: list[TripChoice]
    items: dict[str, StoredItem]
    order: list[str]
    version: str


class VersionedItem(TypedDict):
    record: StoredItem
    version: str


class VersionedTripmate(TypedDict):
    record: Tripmate
    version: str


class VersionedExpense(TypedDict):
    record: Expense
    version: str


class VersionedPayment(TypedDict):
    record: Payment
    version: str


class ItemsRead(TypedDict):
    kind: Literal["items"]
    records: list[VersionedItem]
    nextCursor: str | None


class ItemRead(VersionedItem):
    kind: Literal["item"]


class TripmatesRead(TypedDict):
    kind: Literal["tripmates"]
    records: list[VersionedTripmate]
    nextCursor: str | None


class TripmateRead(VersionedTripmate):
    kind: Literal["tripmate"]


class ExpensesRead(TypedDict):
    kind: Literal["expenses"]
    records: list[VersionedExpense]
    nextCursor: str | None


class ExpenseRead(VersionedExpense):
    kind: Literal["expense"]


class PaymentsRead(TypedDict):
    kind: Literal["payments"]
    records: list[VersionedPayment]
    nextCursor: str | None


class PaymentRead(VersionedPayment):
    kind: Literal["payment"]


class Suggestion(TypedDict):
    fromId: str
    toId: str
    amountMinor: int


class FinanceRead(TypedDict):
    kind: Literal["finance"]
    currency: str
    balances: dict[str, int]
    suggestions: list[Suggestion]


ReadResult = (SnapshotRead | AlternativesRead | ItemsRead | ItemRead | TripmatesRead |
              TripmateRead | ExpensesRead | ExpenseRead | PaymentsRead | PaymentRead | FinanceRead)


class TripChange(TypedDict):
    trip: bool
    order: bool
    alternatives: bool
    items: list[str]
    tripmates: list[str]
    expenses: list[str]
    payments: list[str]
