import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { joinTripAs, openMap } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("calendar ends on the final labeled hour", async ({ page }) => {
  const id = await createEmptyTrip([], "2027-04-10");
  try {
    await page.goto(`/trips/${id}?view=calendar`);
    await joinTripAs(page, "Calendar edge editor");
    const calendar = page.locator("[data-trip-calendar]");
    const finalHourLabel = calendar.locator("[data-calendar-time-gutter] time").last();
    const hourLines = calendar.locator("[data-calendar-hour-lines]");
    const firstDayTrack = calendar.locator("[data-calendar-track]").first();
    await expect(finalHourLabel).toBeVisible();
    await expect(finalHourLabel).toHaveText("30:00");
    const [finalHourLabelBox, hourLinesBox, timeGutterBox, firstDayTrackBox] = await Promise.all([
      finalHourLabel.boundingBox(),
      hourLines.boundingBox(),
      calendar.locator("[data-calendar-time-gutter]").boundingBox(),
      firstDayTrack.boundingBox(),
    ]);
    if (!finalHourLabelBox || !hourLinesBox || !timeGutterBox || !firstDayTrackBox) {
      throw new Error("Missing final calendar hour geometry");
    }
    const trackEnd = hourLinesBox.y + hourLinesBox.height;
    expect(finalHourLabelBox.y + finalHourLabelBox.height / 2).toBeCloseTo(trackEnd, 0);
    expect(timeGutterBox.y + timeGutterBox.height).toBeCloseTo(trackEnd, 0);
    expect(firstDayTrackBox.y + firstDayTrackBox.height).toBeCloseTo(trackEnd, 0);
    await expect
      .poll(() =>
        hourLines.evaluate((canvas: HTMLCanvasElement) => {
          const context = canvas.getContext("2d");
          if (!context || canvas.height === 0) return false;
          const pixels = context.getImageData(0, canvas.height - 1, canvas.width, 1).data;
          return pixels.some((channel, index) => index % 4 === 3 && channel > 0);
        }),
      )
      .toBe(true);
    const calendarScroller = calendar.locator(":scope > div").first();
    await calendarScroller.evaluate((element) => {
      element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
    });
    const [visibleTrackBox, calendarScrollerBox] = await Promise.all([
      firstDayTrack.boundingBox(),
      calendarScroller.boundingBox(),
    ]);
    if (!visibleTrackBox || !calendarScrollerBox) {
      throw new Error("Missing calendar hover geometry");
    }
    const pointer = {
      x: visibleTrackBox.x + visibleTrackBox.width / 2,
      y: calendarScrollerBox.y + calendarScrollerBox.height * 0.65,
    };
    await page.mouse.move(pointer.x, pointer.y);
    const timeGuide = calendar.locator("[data-calendar-time-guide]");
    await expect(timeGuide).toBeVisible();
    const timeGuideBox = await timeGuide.boundingBox();
    if (!timeGuideBox) throw new Error("Missing calendar time guide");
    expect(Math.abs(timeGuideBox.y - pointer.y)).toBeLessThanOrEqual(1);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("calendar transport legs follow overlap lanes and reduce details by width", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Calendar layout coverage runs once");
  const cases = [
    {
      dayId: "2027-04-10",
      lanes: 1,
      duration: true,
      mode: true,
      icon: true,
      destinationStart: "10:05",
      conflict: true,
    },
    {
      dayId: "2027-04-11",
      lanes: 2,
      duration: false,
      mode: true,
      icon: true,
      destinationStart: "11:00",
      conflict: false,
    },
    {
      dayId: "2027-04-12",
      lanes: 4,
      duration: false,
      mode: false,
      icon: false,
      destinationStart: "11:00",
      conflict: false,
    },
    {
      dayId: "2027-04-13",
      lanes: 8,
      duration: false,
      mode: false,
      icon: false,
      destinationStart: "11:00",
      conflict: false,
    },
  ] as const;
  const items = cases.flatMap(({ dayId, lanes, destinationStart }) => [
    ...Array.from({ length: lanes }, (_, index) =>
      itemForCreate("place", dayId, {
        id: `route-${dayId}-${index}`,
        title: `Route source ${dayId} ${index}`,
        place: { placeId: `route-place-${dayId}-${index}` },
        startTime: "09:00",
        durationMinutes: 60,
      }),
    ),
    itemForCreate("place", dayId, {
      id: `route-${dayId}-destination`,
      title: `Route destination ${dayId}`,
      place: { placeId: `route-place-${dayId}-destination` },
      startTime: destinationStart,
      durationMinutes: 60,
    }),
  ]);
  const id = await createEmptyTrip(items, "2027-04-13");
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1.25,
      mobile: false,
    });
    await page.goto(`/trips/${id}?view=calendar#2027-04-10`);
    await joinTripAs(page, "Route layout editor");
    const calendar = page.getByRole("region", { name: "Trip calendar" });
    const fourLanes = calendar.locator(`[data-calendar-track="${cases[2].dayId}"]`);
    await expect(fourLanes.locator("[data-calendar-route-icon]").first()).toBeVisible();
    await openMap(page);
    await calendar.locator("[data-calendar-time-gutter]").evaluate((element) => {
      element.parentElement?.style.setProperty("--calendar-track-height", "2880px");
    });

    for (const expected of cases) {
      const track = calendar.locator(`[data-calendar-track="${expected.dayId}"]`);
      const source = track.locator(`[data-calendar-item-id="route-${expected.dayId}-0"]`);
      const route = track.locator("[data-calendar-route-leg]").first();
      await expect(route).toBeVisible();
      const sourceBox = await source.boundingBox();
      const routeBox = await route.boundingBox();
      if (!sourceBox || !routeBox) throw new Error("Missing route lane geometry");
      const trackBox = await track.boundingBox();
      if (!trackBox) throw new Error("Missing calendar track geometry");
      expect(routeBox.height).toBeCloseTo((trackBox.height * 15) / (24 * 60), 0);
      const em = await route.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).fontSize),
      );
      expect(routeBox.x - sourceBox.x).toBeCloseTo(em * 0.35, 0);
      expect(sourceBox.width - routeBox.width).toBeCloseTo(em * 0.7, 0);
      const connector = await route.locator("i").evaluate((line) => {
        const bounds = line.getBoundingClientRect();
        const routeBounds = line.parentElement?.getBoundingClientRect();
        const style = getComputedStyle(line);
        return {
          deviceWidth: bounds.width * devicePixelRatio,
          deviceCapHeight:
            Number.parseFloat(getComputedStyle(line, "::after").height) * devicePixelRatio,
          offset: routeBounds ? bounds.left - routeBounds.left : 0,
          expectedOffset: Number.parseFloat(style.fontSize) * 0.2,
        };
      });
      expect(connector.deviceWidth).toBeCloseTo(2, 1);
      expect(connector.deviceCapHeight).toBeCloseTo(2, 1);
      expect(connector.offset).toBeCloseTo(connector.expectedOffset, 1);
      if (expected.lanes === 1) {
        const routeInfo = route.locator("[data-calendar-route-info]");
        const routeInfoBox = await routeInfo.boundingBox();
        if (!routeInfoBox) throw new Error("Missing route label geometry");
        expect(routeInfoBox.width).toBeLessThan(routeBox.width * 0.75);
        await expect(routeInfo).toHaveCSS("justify-self", "start");
        const labelGap = await route.evaluate((element) => {
          const line = element.querySelector("i");
          const info = element.querySelector("[data-calendar-route-info]");
          if (!line || !info) return null;
          return info.getBoundingClientRect().left - line.getBoundingClientRect().right;
        });
        expect(labelGap).not.toBeNull();
        expect(labelGap ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(em * 0.5);
      }

      const duration = route.locator("[data-calendar-route-duration]");
      const mode = route.locator("[data-calendar-route-mode]");
      const icon = route.locator("[data-calendar-route-icon]");
      if (expected.duration) await expect(duration).toBeVisible();
      else await expect(duration).toBeHidden();
      if (expected.mode) await expect(mode).toBeVisible();
      else await expect(mode).toBeHidden();
      if (expected.icon) await expect(icon).toBeVisible();
      else await expect(icon).toBeHidden();
      await expect(route).toHaveAttribute("aria-label", /.+ - .+/);
      if (expected.conflict) {
        const colors = await route.evaluate((element) => {
          const line = element.querySelector("i");
          const info = element.querySelector("[data-calendar-route-info]");
          if (!line || !info) return null;
          const probe = document.createElement("span");
          probe.style.color = "var(--color-danger)";
          element.append(probe);
          const danger = getComputedStyle(probe).color;
          probe.remove();
          return {
            line: getComputedStyle(line).backgroundColor,
            end: getComputedStyle(line, "::after").backgroundColor,
            label: getComputedStyle(info).color,
            danger,
          };
        });
        expect(colors).toEqual({
          line: colors?.danger,
          end: colors?.danger,
          label: colors?.danger,
          danger: colors?.danger,
        });
      }
    }
  } finally {
    if (!page.isClosed()) await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});
