import { expect, it, vi } from "vitest";
import { formatDay } from "./calendar-coordinates";

it("keeps the trip date for a viewer in UTC+14", () => {
  vi.stubEnv("TZ", "Pacific/Kiritimati");
  try {
    expect(formatDay("2027-04-10", "en")).toBe("Sat, Apr 10");
  } finally {
    vi.unstubAllEnvs();
  }
});
