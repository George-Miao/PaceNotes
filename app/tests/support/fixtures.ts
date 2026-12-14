import { test as base } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db, sql } from "../../src/db/client";
import { trips } from "../../src/db/schema";
import { mockGoogle } from "./google";
import { seedLargeTrip } from "./trips";

export const test = base.extend<{ tripId: string }, { database: typeof db }>({
  database: [
    async ({ browserName: _browserName }, use) => {
      await use(db);
      await sql.end();
    },
    { scope: "worker", auto: true },
  ],
  page: async ({ page }, use) => {
    await mockGoogle(page);
    await use(page);
  },
  tripId: async ({ database }, use) => {
    const id = crypto.randomUUID().replaceAll("-", "");
    try {
      await seedLargeTrip(id);
      await use(id);
    } finally {
      await database.delete(trips).where(eq(trips.id, id));
    }
  },
});
