import type { TripSnapshot } from "../trip/model";
import { compareId, convertedShares, dateOfPayment, originalShares } from "./money";

const csvColumns = [
  "record_type",
  "expense_id",
  "settlement_id",
  "date",
  "description",
  "category",
  "item_id",
  "item_title",
  "role",
  "tripmate_name",
  "payer_name",
  "from_name",
  "to_name",
  "split_kind",
  "amount_minor",
  "currency",
  "trip_amount_minor",
  "trip_currency",
  "expense_total_minor",
  "share_weight",
  "share_weight_total",
  "fx_rate",
  "fx_requested_date",
  "fx_observed_date",
  "fx_source",
  "fx_stale",
  "note",
  "paid_at",
  "share_specified",
] as const;
type CsvColumn = (typeof csvColumns)[number];
type CsvRow = Partial<Record<CsvColumn, string | number | boolean | undefined>>;

function csvCell(value: string | number | boolean | undefined): string {
  if (value === undefined) return "";
  const text = String(value);
  // Avoid spreadsheet formula execution from names, descriptions, notes and record IDs.
  const safe = /^\s*(?:[=+\-@]|\t|\r|\n)/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportExpensesCsv(snapshot: TripSnapshot): string {
  const rows: CsvRow[] = [];
  const friendName = (id: string): string => snapshot.friends[id]?.name ?? "";
  const sortedExpenses = Object.values(snapshot.expenses).sort(
    (a, b) => compareId(a.date ?? "\uffff", b.date ?? "\uffff") || compareId(a.id, b.id),
  );
  for (const expense of sortedExpenses) {
    const common: CsvRow = {
      record_type: "expense",
      expense_id: expense.id,
      date: expense.date ?? "",
      description: expense.description,
      category: expense.category,
      item_id: expense.itemId ?? "",
      item_title: expense.itemId ? (snapshot.items[expense.itemId]?.title ?? "") : "",
      payer_name: friendName(expense.payerId),
      split_kind: expense.split.kind,
      currency: expense.currency,
      trip_currency: snapshot.currency ?? "",
      expense_total_minor: expense.amountMinor,
      fx_rate: expense.conversion.stale ? undefined : expense.conversion.rate,
      fx_requested_date: expense.conversion.requestedDate ?? "",
      fx_observed_date: expense.conversion.observedDate,
      fx_source: expense.conversion.source,
      fx_stale: expense.conversion.stale,
    };
    if (expense.split.kind === "payer") {
      rows.push({
        ...common,
        role: "payer",
        tripmate_name: friendName(expense.payerId),
        amount_minor: expense.amountMinor,
        trip_amount_minor: expense.conversion.stale ? undefined : expense.conversion.amountMinor,
      });
      continue;
    }
    const original = originalShares(expense);
    const converted = expense.conversion.stale ? null : convertedShares(expense, original);
    for (const [id, originalShare] of Object.entries(original).sort(([a], [b]) =>
      compareId(a, b),
    )) {
      rows.push({
        ...common,
        role: "share",
        tripmate_name: friendName(id),
        amount_minor: originalShare,
        trip_amount_minor: converted?.[id],
        share_weight: originalShare,
        share_weight_total: expense.amountMinor,
        share_specified:
          expense.split.kind === "exact" ||
          (expense.split.kind === "mixed" && id in expense.split.shares),
      });
    }
  }
  const sortedSettlements = Object.values(snapshot.settlements).sort(
    (a, b) => compareId(a.paidAt, b.paidAt) || compareId(a.id, b.id),
  );
  for (const settlement of sortedSettlements) {
    rows.push({
      record_type: "settlement",
      settlement_id: settlement.id,
      date: dateOfPayment(settlement.paidAt, snapshot.timeZone),
      role: "payment",
      from_name: friendName(settlement.fromId),
      to_name: friendName(settlement.toId),
      amount_minor: settlement.amountMinor,
      currency: settlement.currency,
      trip_amount_minor: settlement.conversion.stale
        ? undefined
        : settlement.conversion.amountMinor,
      trip_currency: snapshot.currency ?? "",
      fx_rate: settlement.conversion.stale ? undefined : settlement.conversion.rate,
      fx_requested_date: settlement.conversion.requestedDate ?? "",
      fx_observed_date: settlement.conversion.observedDate,
      fx_source: settlement.conversion.source,
      fx_stale: settlement.conversion.stale,
      note: settlement.note,
      paid_at: settlement.paidAt,
    });
  }
  return `${[
    csvColumns.map(csvCell).join(","),
    ...rows.map((row) => csvColumns.map((key) => csvCell(row[key])).join(",")),
  ].join("\r\n")}\r\n`;
}
