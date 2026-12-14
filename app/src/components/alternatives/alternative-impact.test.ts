import { describe, expect, it } from "vitest";
import type { TripChoice, TripOption } from "~/features/trip/alternatives";
import { removalImpact } from "./alternative-impact";

const dayId = "2027-05-10";
function option(id: string, ...items: string[]): TripOption {
  return {
    id,
    name: id,
    note: "",
    placements: items.map((itemId, position) => ({
      itemId,
      position,
      dayId,
      startTime: null,
      timeChoice: null,
      durationMinutes: 15,
      travelMode: "TRANSIT",
      lodging: null,
    })),
  };
}

function choice(
  id: string,
  parentOptionId: string | null,
  selected: TripOption,
  ...others: TripOption[]
): TripChoice {
  return {
    id,
    dayId,
    parentOptionId,
    name: id,
    selectedId: selected.id,
    options: [selected, ...others],
  };
}

const early = option("Early", "Train");
const late = option("Late", "Train");
const direct = option("Direct", "Bus", "Lunch");
const transport = choice("Transport", null, late, early, direct);
const short = option("Short", "Museum");
const visit = choice("Visit", late.id, short, option("Long", "Museum", "Tea"));
const lunch = choice("Lunch break", short.id, option("Cafe", "Lunch"), option("Skip"));
const choices = [transport, visit, lunch];

describe("alternatives confirmation", () => {
  it("names discarded descendants but excludes linked items kept elsewhere from the inbox warning", () => {
    const result = removalImpact(choices, transport, late);
    expect(result.removedChoices.map((choice) => choice.name)).toEqual(["Visit", "Lunch break"]);
    expect(result.inbox).toEqual(["Museum", "Tea"]);
    expect(result.replacement?.name).toBe("Early");
  });

  it("picks the preceding option when the last selected option is removed", () => {
    const selected = { ...transport, selectedId: direct.id };
    const result = removalImpact([selected, visit, lunch], selected, direct);
    expect(result.replacement?.name).toBe("Early");
    expect(result.inbox).toEqual(["Bus"]);
  });

  it("preserves the survivor's nested choices on promotion instead of collapsing them", () => {
    const pair = choice("Pair", null, direct, late);
    const result = removalImpact([pair, visit, lunch], pair, direct);
    expect(result.promoted?.name).toBe("Late");
    expect(result.removedChoices).toEqual([]);
    expect(result.inbox).toEqual(["Bus"]);
  });

  it("keeps only the selected path when collapsing and reports every flattened choice", () => {
    const result = removalImpact(choices, transport);
    expect(result.kept.map((option) => option.name)).toEqual(["Late", "Short", "Cafe"]);
    expect(result.removedChoices.map((choice) => choice.name)).toEqual(["Visit", "Lunch break"]);
    expect(new Set(result.inbox)).toEqual(new Set(["Tea", "Bus"]));
  });
});
