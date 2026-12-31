import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { itemForCreate, lodgingForDates } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { joinTripAs, openMap } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("transport endpoints connect to adjacent itinerary places", async ({ page }, testInfo) => {
  const dayId = "2027-04-10";
  const before = itemForCreate("place", dayId, {
    title: "Before transport",
    place: { placeId: "before-transport" },
  });
  const transport = itemForCreate("transport", dayId, {
    title: "Train",
    transport: {
      mode: "train",
      customMode: "",
      from: { placeId: "transport-from" },
      to: { placeId: "transport-to" },
    },
  });
  const after = itemForCreate("place", dayId, {
    title: "After transport",
    place: { placeId: "after-transport" },
  });
  const fromOnly = itemForCreate("transport", dayId, {
    title: "Departing train",
    transport: {
      mode: "train",
      customMode: "",
      from: { placeId: "second-transport-from" },
      to: null,
    },
  });
  const middle = itemForCreate("place", dayId, {
    title: "Between transports",
    place: { placeId: "between-transports" },
  });
  const toOnly = itemForCreate("transport", dayId, {
    title: "Arriving train",
    transport: {
      mode: "train",
      customMode: "",
      from: null,
      to: { placeId: "second-transport-to" },
    },
  });
  const end = itemForCreate("place", dayId, {
    title: "After one-sided transport",
    place: { placeId: "after-one-sided-transport" },
  });
  const noEndpoints = itemForCreate("transport", dayId, {
    title: "Unlocated transport",
    transport: {
      mode: "train",
      customMode: "",
      from: null,
      to: null,
    },
  });
  const id = await createEmptyTrip([
    before,
    transport,
    after,
    fromOnly,
    middle,
    toOnly,
    end,
    noEndpoints,
  ]);
  try {
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Transport routing");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    await openMap(page);
    const units = page.locator(".day-section").first().locator(".itinerary-unit");
    const unit = (title: string) =>
      units.filter({ has: page.getByRole("button", { name: title, exact: true }) });
    await expect(unit("Before transport").locator(".transport-leg")).toHaveCount(0);
    await expect(unit("Train").locator(".transport-leg")).toBeVisible();
    await expect(unit("After transport").locator(".transport-leg")).toBeVisible();
    await expect(unit("Departing train").locator(".transport-leg")).toBeVisible();
    await expect(unit("Between transports").locator(".transport-leg")).toHaveCount(0);
    await expect(unit("Arriving train").locator(".transport-leg")).toHaveCount(0);
    await expect(unit("After one-sided transport").locator(".transport-leg")).toBeVisible();
    await expect(unit("Train").locator(".entry-stop")).toHaveText(["2", "3"]);
    await expect(unit("Departing train").locator(".entry-stop")).toHaveText("5");
    await expect(unit("Arriving train").locator(".entry-stop")).toHaveText("7");
    await expect(unit("Unlocated transport").locator(".entry-stop")).toHaveCount(0);

    const dayLink = page.getByRole("link", { name: "Open this day in Google Maps" });
    await expect(dayLink).toHaveAttribute("href", /destination_place_id=after-one-sided-transport/);
    const { searchParams } = new URL((await dayLink.getAttribute("href")) ?? "");
    expect(searchParams.get("origin_place_id")).toBe("before-transport");
    expect(searchParams.get("waypoint_place_ids")).toBe(
      "transport-from|transport-to|after-transport|second-transport-from|between-transports|second-transport-to",
    );
    expect(searchParams.has("travelmode")).toBe(false);

    if (testInfo.project.name !== "mobile") {
      // Keep the last drop target outside the sheet's auto-scroll zone.
      await page.setViewportSize({ width: 1280, height: 960 });
      const train = unit("Train");
      const trainEntry = train.locator(".itinerary-entry");
      const trainLeg = train.locator(".transport-leg");
      const displaced = unit("Departing train");
      const displacedEntry = displaced.locator(".itinerary-entry");
      const displacedLeg = displaced.locator(".transport-leg");
      const displacedSummary = displacedLeg.locator(".leg-summary");
      const displacedMode = displacedLeg.locator(".leg-mode");
      const displacedRail = displacedLeg.locator(".leg-rail");
      const trainBox = await trainEntry.boundingBox();
      const trainLegBox = await trainLeg.boundingBox();
      const displacedBox = await displacedEntry.boundingBox();
      const displacedLegBox = await displacedLeg.boundingBox();
      const displacedSummaryBox = await displacedSummary.boundingBox();
      const displacedModeBox = await displacedMode.boundingBox();
      if (
        !trainBox ||
        !trainLegBox ||
        !displacedBox ||
        !displacedLegBox ||
        !displacedSummaryBox ||
        !displacedModeBox
      )
        throw new Error("Missing transport drag geometry");
      const list = train.locator(
        "xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' itinerary-list ')][1]",
      );
      const listHeightBefore = await list.evaluate(
        (element) => element.getBoundingClientRect().height,
      );
      const nextTop = () =>
        train.evaluate((element) => {
          const next = element.nextElementSibling?.querySelector(
            ".transport-leg, .itinerary-entry",
          );
          if (!next) throw new Error("Missing entry after train");
          return next.getBoundingClientRect().top;
        });
      const nextTopBefore = await nextTop();
      const x = trainBox.x + trainBox.width / 2;
      const y = trainBox.y + trainBox.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await list.evaluate((element, initialY) => {
        let pointerY = initialY;
        const trackPointer = (event: MouseEvent) => {
          pointerY = event.clientY;
        };
        document.addEventListener("mousemove", trackPointer);
        const tops: number[] = [];
        const started = performance.now();
        const sample = () => {
          const card = element.querySelector(".itinerary-entry.is-dragging");
          if (pointerY >= initialY + 11 && card) tops.push(card.getBoundingClientRect().top);
          if (performance.now() - started < 350) requestAnimationFrame(sample);
          else {
            document.removeEventListener("mousemove", trackPointer);
            element.dataset.dragLiftTops = JSON.stringify(tops);
          }
        };
        requestAnimationFrame(sample);
      }, y);
      await page.mouse.move(x + 12, y + 12, { steps: 4 });
      await expect(trainEntry).toHaveClass(/is-dragging/);
      await expect(list).toHaveAttribute("data-drag-lift-tops", /.+/);
      const liftTops = await list.evaluate((element) => {
        const tops = JSON.parse(element.dataset.dragLiftTops ?? "[]") as number[];
        delete element.dataset.dragLiftTops;
        return tops;
      });
      if (liftTops.length < 2) throw new Error("Missing steady drag frames");
      expect(Math.max(...liftTops) - Math.min(...liftTops)).toBeLessThanOrEqual(1);
      await expect(train.locator(".transport-leg")).toHaveCount(0);
      await expect(list).toHaveAttribute("data-transport-drop-preview", "");
      const sourcePreviewLeg = await list.locator(".leg-preview").boundingBox();
      if (!sourcePreviewLeg) throw new Error("Missing source transport preview");
      expect(sourcePreviewLeg.y).toBeCloseTo(trainLegBox.y, 0);
      expect(sourcePreviewLeg.height).toBeCloseTo(trainLegBox.height, 0);
      await expect(list.locator(".leg-preview .leg-summary")).toHaveText("Transport");
      await expect(list.locator(".leg-preview .leg-mode, .leg-preview .leg-export")).toHaveCount(0);
      await expect(train.locator(".itinerary-entry")).toHaveCount(1);
      await expect(list).toHaveAttribute("data-drop-preview", "");
      const originalPreviewTop = await list.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return box.top + Number.parseFloat(getComputedStyle(element, "::after").top);
      });
      expect(originalPreviewTop).toBeCloseTo(trainBox.y, 0);
      expect(await nextTop()).toBeCloseTo(nextTopBefore, 0);
      const listHeightAtOrigin = await list.evaluate(
        (element) => element.getBoundingClientRect().height,
      );
      expect(listHeightAtOrigin).toBeCloseTo(listHeightBefore, 0);
      const unchangedEntry = await displacedEntry.boundingBox();
      const unchangedSummary = await displacedSummary.boundingBox();
      const unchangedMode = await displacedMode.boundingBox();
      if (!unchangedEntry || !unchangedSummary || !unchangedMode)
        throw new Error("Missing original-slot entries");
      const entryShift = unchangedEntry.y - displacedBox.y;
      expect(unchangedSummary.y - displacedSummaryBox.y).toBeCloseTo(entryShift, 0);
      expect(unchangedMode.y - displacedModeBox.y).toBeCloseTo(entryShift, 0);
      await page.mouse.move(
        displacedBox.x + displacedBox.width / 2,
        displacedBox.y - trainBox.height / 2,
        { steps: 8 },
      );
      await expect(list).toHaveAttribute("data-drop-preview", "");
      await expect
        .poll(async () => {
          const preceding = await unit("After transport").locator(".itinerary-entry").boundingBox();
          const previewLeg = await list.locator(".leg-preview").boundingBox();
          if (!preceding || !previewLeg) throw new Error("Missing transport preview geometry");
          return Math.max(0, preceding.y + preceding.height - previewLeg.y);
        })
        .toBeLessThanOrEqual(1);
      const shiftedEntry = await displacedEntry.boundingBox();
      const shiftedLeg = await displacedLeg.boundingBox();
      if (!shiftedEntry || !shiftedLeg) throw new Error("Missing moved transport geometry");
      expect(shiftedLeg.y - displacedLegBox.y).toBeCloseTo(shiftedEntry.y - displacedBox.y, 0);
      const preview = await list.evaluate((element) => {
        const listBox = element.getBoundingClientRect();
        const style = getComputedStyle(element, "::after");
        return {
          top: listBox.top + Number.parseFloat(style.top),
          height: Number.parseFloat(style.height),
        };
      });
      const shiftedRail = await displacedRail.boundingBox();
      if (!shiftedRail) throw new Error("Missing moved transport rail");
      expect(preview.top + preview.height).toBeCloseTo(shiftedRail.y, 0);
      expect(preview.height).toBeCloseTo(trainBox.height, 0);
      const targetPreviewLeg = await list.locator(".leg-preview").boundingBox();
      if (!targetPreviewLeg) throw new Error("Missing target transport preview");
      expect(targetPreviewLeg.y).toBeCloseTo(preview.top - (trainBox.y - trainLegBox.y), 0);
      expect(targetPreviewLeg.height).toBeCloseTo(trainLegBox.height, 0);
      expect(preview.top).toBeCloseTo(targetPreviewLeg.y + targetPreviewLeg.height, 0);
      await expect(list.locator(".leg-preview .leg-summary")).toHaveText("Transport");
      await page.mouse.move(x, y, { steps: 8 });
      await expect(list).toHaveAttribute("data-drop-preview", "");
      const returnedPreviewTop = await list.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return box.top + Number.parseFloat(getComputedStyle(element, "::after").top);
      });
      expect(returnedPreviewTop).toBeCloseTo(trainBox.y, 0);
      await expect(train.locator(".transport-leg")).toHaveCount(0);
      const returnedPreviewLeg = await list.locator(".leg-preview").boundingBox();
      if (!returnedPreviewLeg) throw new Error("Missing returned transport preview");
      expect(returnedPreviewLeg.y).toBeCloseTo(trainLegBox.y, 0);
      expect(await nextTop()).toBeLessThanOrEqual(nextTopBefore + 1);
      await expect.poll(nextTop).toBeCloseTo(nextTopBefore, 0);
      const listHeightAtReturn = await list.evaluate(
        (element) => element.getBoundingClientRect().height,
      );
      expect(listHeightAtReturn).toBeCloseTo(listHeightBefore, 0);
      await expect
        .poll(async () => {
          const entry = await displacedEntry.boundingBox();
          const summary = await displacedSummary.boundingBox();
          const mode = await displacedMode.boundingBox();
          if (!entry || !summary || !mode) throw new Error("Missing original-slot transport leg");
          const entryShift = entry.y - displacedBox.y;
          return [
            Math.round(summary.y - displacedSummaryBox.y - entryShift),
            Math.round(mode.y - displacedModeBox.y - entryShift),
          ];
        })
        .toEqual([0, 0]);
      const farTarget = await unit("Unlocated transport").locator(".itinerary-entry").boundingBox();
      if (!farTarget) throw new Error("Missing far drop target");
      await page.mouse.move(farTarget.x + 20, farTarget.y + farTarget.height - 8, { steps: 12 });
      await expect(list).toHaveAttribute("data-drop-preview", "");
      await list.evaluate((element, itemId) => {
        const tops: number[] = [];
        const started = performance.now();
        const sample = () => {
          const card = element.querySelector<HTMLElement>(`[data-rfd-draggable-id="${itemId}"]`);
          if (card && !card.classList.contains("is-dragging"))
            tops.push(card.getBoundingClientRect().top);
          if (performance.now() - started < 650) requestAnimationFrame(sample);
          else element.dataset.dropTops = JSON.stringify(tops);
        };
        requestAnimationFrame(sample);
      }, transport.id);
      await page.mouse.up();
      await expect(page.locator(".itinerary-entry.is-dragging")).toHaveCount(0);
      await expect(units.last().locator(".entry-select")).toHaveText("Train");
      await expect(train.locator(".transport-leg")).toHaveCount(0);
      await expect(list).toHaveAttribute("data-drop-tops", /.+/);
      const dropTops = await list.evaluate((element) => {
        const tops = JSON.parse(element.dataset.dropTops ?? "[]") as number[];
        delete element.dataset.dropTops;
        return tops;
      });
      const settledTrain = await train.locator(".itinerary-entry").boundingBox();
      if (!settledTrain || dropTops.length < 2) throw new Error("Missing drop motion");
      expect(Math.max(...dropTops) - settledTrain.y).toBeLessThanOrEqual(1);
      const laterEntry = unit("After one-sided transport").locator(".itinerary-entry");
      const laterBox = await laterEntry.boundingBox();
      const earlierBox = await displacedEntry.boundingBox();
      if (!laterBox || !earlierBox) throw new Error("Missing transport reorder targets");
      await page.mouse.move(laterBox.x + laterBox.width / 2, laterBox.y + laterBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(
        laterBox.x + laterBox.width / 2 + 12,
        laterBox.y + laterBox.height / 2 + 12,
        {
          steps: 4,
        },
      );
      await expect(laterEntry).toHaveClass(/is-dragging/);
      await list.evaluate((element) => {
        const target = [...element.querySelectorAll(".itinerary-unit")].find(
          (item) => item.querySelector(".entry-select")?.textContent === "Departing train",
        );
        const entry = target?.querySelector(".itinerary-entry");
        const leg = target?.querySelector(".transport-leg");
        if (!entry || !leg) throw new Error("Missing displaced transport pair");
        const entryTop = entry.getBoundingClientRect().top;
        const legTop = leg.getBoundingClientRect().top;
        const frames: Array<[number, number]> = [];
        const started = performance.now();
        const sample = () => {
          frames.push([
            entry.getBoundingClientRect().top - entryTop,
            leg.getBoundingClientRect().top - legTop,
          ]);
          if (performance.now() - started < 350) requestAnimationFrame(sample);
          else element.dataset.transportFrames = JSON.stringify(frames);
        };
        requestAnimationFrame(sample);
      });
      await page.mouse.move(earlierBox.x + earlierBox.width / 2, earlierBox.y + 8, { steps: 8 });
      await expect(list).toHaveAttribute("data-transport-frames", /.+/);
      const motion = await list.evaluate((element) => {
        const frames = JSON.parse(element.dataset.transportFrames ?? "[]") as Array<
          [number, number]
        >;
        delete element.dataset.transportFrames;
        return {
          travel: Math.max(...frames.map(([entry]) => Math.abs(entry))),
          mismatch: Math.max(...frames.map(([entry, leg]) => Math.abs(entry - leg))),
        };
      });
      expect(motion.travel).toBeGreaterThan(5);
      expect(motion.mismatch).toBeLessThanOrEqual(1);
      await page.mouse.up();
      await expect(laterEntry).not.toHaveClass(/is-dragging/);
      await expect(
        page.getByRole("button", { name: "Stop 3: After one-sided transport", exact: true }),
      ).toBeVisible();
      await expect(laterEntry.locator(".entry-stop")).toHaveText("3");
    }
    await expect(page.locator(".map-number-marker")).toHaveCount(8);
    await expect(page.locator(".map-number-marker span")).toHaveText([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
    ]);
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("places across days have transport unless lodging separates them", async ({
  page,
}, testInfo) => {
  const mobile = testInfo.project.name === "mobile";
  const dayOne = itemForCreate("place", "2027-04-10", {
    title: "Day one place",
    place: { placeId: "museum" },
  });
  const lodging = itemForCreate("lodging", "2027-04-10", {
    title: "Overnight stay",
    place: { placeId: "overnight-stay" },
    lodging: lodgingForDates("2027-04-10", "2027-04-11"),
  });
  const dayTwo = itemForCreate("place", "2027-04-11", {
    title: "Day two place",
    place: { placeId: "day-two-place" },
  });
  const dayThree = itemForCreate("place", "2027-04-12", {
    title: "Day three place",
    place: { placeId: "day-three-place" },
  });
  const id = await createEmptyTrip([dayOne, lodging, dayTwo, dayThree]);
  try {
    const dates = page.locator(".date-tabs [data-day-tab]");
    await page.goto(`/trips/${id}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Cross-day transport");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    await openMap(page);
    const days = page.locator(".day-section");
    await expect(days.nth(0).locator(".missing-lodging")).toHaveCount(0);
    const missingLodging = days.nth(1).locator(".missing-lodging");
    await expect(missingLodging).toHaveText("No lodging");

    await expect(days.nth(2).locator(".missing-lodging")).toHaveCount(0);
    const routeComputes = () =>
      page.evaluate(
        () =>
          (
            globalThis as typeof globalThis & {
              __pacenotesRouteComputes?: number;
            }
          ).__pacenotesRouteComputes ?? 0,
      );
    await expect(days.nth(0).locator(".itinerary-unit .transport-leg")).toBeVisible();
    await expect.poll(routeComputes).toBeGreaterThan(0);
    await expect(days.nth(0).locator(".entry-stop")).toHaveText(["1", "2"]);
    await expect(days.nth(1).locator(".entry-stop")).toHaveText(["2", "1"]);
    await expect(days.nth(0).locator(".route-endpoint-start")).toHaveCount(0);
    await expect(days.nth(0).locator(".route-endpoint-end")).toHaveCount(0);
    await expect(days.nth(1).locator(".route-endpoint-start")).toHaveCount(0);
    await page.getByRole("button", { name: "Map location: Museum", exact: true }).click();
    const placeDetails = page.getByRole("dialog", { name: "Place details" });
    const removeFromDay = placeDetails.getByRole("button", { name: "Remove from day 1" });
    await expect(removeFromDay).toHaveClass(/danger-button/);
    await removeFromDay.click();
    await expect(placeDetails).toHaveCount(0);
    await expect(days.nth(0).getByRole("button", { name: "Day one place" })).toHaveCount(0);
    await expect(
      page.locator(".inbox-section").getByRole("button", { name: "Day one place", exact: true }),
    ).toBeVisible();
    const dayThreeUnit = days
      .nth(2)
      .locator(".itinerary-unit")
      .filter({ has: page.getByRole("button", { name: "Day three place", exact: true }) });

    await dates.nth(1).click();
    await expect(dates.nth(1)).toHaveAttribute("aria-current", "date");
    await expect(days.nth(1).locator(".itinerary-unit .transport-leg")).toHaveCount(1);
    await expect(days.nth(1).locator(".route-endpoint-start")).toHaveCount(0);
    await expect(days.nth(1).locator(".route-endpoint-end")).toHaveCount(0);
    await dates.nth(2).click();
    await expect(dates.nth(2)).toHaveAttribute("aria-current", "date");
    const leg = days.nth(2).locator(".itinerary-unit .transport-leg");
    await expect(leg).toBeVisible();
    await expect(leg.locator(".leg-cap")).toHaveCount(0);
    const transportStart = days.nth(2).locator(".route-endpoint-start");
    await expect(transportStart).toHaveClass(/route-endpoint-transport/);
    await expect(transportStart.locator(".route-endpoint-cap")).toHaveCount(1);
    await expect(transportStart.locator(".route-endpoint-rail")).toBeHidden();
    expect((await transportStart.boundingBox())?.height).toBe(0);
    await expect(days.nth(2).locator(".route-endpoint-end")).toHaveCount(0);
    const summary = leg.locator(".leg-summary");
    await expect(summary).toHaveText("10 min - 1.0 km");
    await expect(page.locator(".transport-leg").filter({ hasText: "Updating route" })).toHaveCount(
      0,
    );
    const travelMode = leg.getByRole("combobox", { name: /^Travel mode:/ });
    await expect(travelMode).toHaveAccessibleName("Travel mode: Car");
    const plannerPanel = page.locator(".planner-panel");
    await expect
      .poll(async () => {
        const before = await plannerPanel.evaluate((panel) => panel.scrollTop);
        await page.waitForTimeout(120);
        const after = await plannerPanel.evaluate((panel) => panel.scrollTop);
        return Math.abs(after - before);
      })
      .toBeLessThan(1);

    await expect.poll(routeComputes).toBeGreaterThan(0);
    const beforeModeChange = await routeComputes();
    await travelMode.click();
    await page.getByRole("option", { name: "Walk", exact: true }).click();
    await expect(travelMode).toHaveAccessibleName("Travel mode: Walk");
    await expect(summary).toHaveText("10 min - 1.0 km");
    await expect.poll(routeComputes).toBeGreaterThan(beforeModeChange);

    let routeComputesBeforeEditing = await routeComputes();
    await dayThreeUnit
      .getByRole("button", { name: "Day three place", exact: true })
      .click({ position: { x: 8, y: 8 } });
    await page.waitForTimeout(500);
    expect(await routeComputes()).toBe(routeComputesBeforeEditing);
    const editor = page.locator(".item-editor");
    const closeEditor = page.getByRole("button", { name: "Close editor" });
    if (mobile) await closeEditor.click();
    else await dayThreeUnit.locator(".itinerary-entry").click({ position: { x: 5, y: 5 } });
    await expect(editor).toHaveCount(0);
    await dayThreeUnit.locator(".itinerary-entry").click({ position: { x: 5, y: 5 } });
    await expect(editor).toBeVisible();
    await dates.nth(1).click();
    await expect(dates.nth(1)).toHaveAttribute("aria-current", "date");
    const dayTwoEntry = days
      .nth(1)
      .locator(".itinerary-unit")
      .filter({ has: page.getByRole("button", { name: "Day two place", exact: true }) })
      .locator(".itinerary-entry");
    await dayTwoEntry.click({ position: { x: 5, y: 5 } });
    await expect(editor.getByRole("heading", { name: "Day two place" })).toBeVisible();
    if (mobile) await closeEditor.click();
    else await dayTwoEntry.click({ position: { x: 5, y: 5 } });
    await expect(editor).toHaveCount(0);
    await dates.nth(2).click();
    await expect(dates.nth(2)).toHaveAttribute("aria-current", "date");
    await dayThreeUnit.locator(".itinerary-entry").click({ position: { x: 5, y: 5 } });
    await expect(editor).toBeVisible();
    await page.waitForTimeout(1_000);
    routeComputesBeforeEditing = await routeComputes();
    const actions = [
      editor.getByRole("button", { name: "Edit Day three place label" }),
      editor.getByRole("button", { name: "Change place" }),
      editor.getByRole("button", { name: "Change to reservation" }),
      ...(mobile ? [] : [closeEditor]),
    ];
    const actionBoxes = await Promise.all(actions.map((action) => action.boundingBox()));
    const actionCenters = actionBoxes.flatMap((box) => (box ? [box.y + box.height / 2] : []));
    expect(Math.max(...actionCenters) - Math.min(...actionCenters)).toBeLessThan(1);

    await editor.getByRole("button", { name: "Day three place", exact: true }).click();
    await editor.getByLabel("Itinerary label").fill("Day three place revised");
    await editor.getByLabel("Itinerary label").press("Enter");
    await page.waitForTimeout(700);
    await expect(dates.nth(2)).toHaveAttribute("aria-current", "date");
    expect(await routeComputes()).toBe(routeComputesBeforeEditing);

    await actions[1]?.click();
    await page.waitForTimeout(500);
    expect(await routeComputes()).toBe(routeComputesBeforeEditing);
    await page
      .locator('gmp-place-autocomplete[aria-label="Place"]')
      .evaluate((element, placeId) => {
        element.dispatchEvent(
          Object.assign(new Event("gmp-select"), {
            placePrediction: {
              toPlace: () => ({
                id: placeId,
                displayName: "Test destination",
                location: { lat: () => 35.67, lng: () => 139.65 },
                fetchFields: async () => ({}),
              }),
            },
          }),
        );
      }, "changed-day-three-place");
    await expect.poll(routeComputes).toBe(routeComputesBeforeEditing + 1);
    let conversionConfirmation = "";
    page.once("dialog", (dialog) => {
      conversionConfirmation = dialog.message();
      void dialog.accept();
    });
    await actions[2]?.click();
    expect(conversionConfirmation).toBe("Change this place to a reservation?");
    await expect(editor.getByRole("group", { name: "Reservation" })).toBeVisible();
    await editor.getByLabel("Start time").fill("09:00");
    await closeEditor.click();
    await page.reload();
    await page
      .getByRole("button", { name: "Day three place revised", exact: true })
      .click({ position: { x: 8, y: 8 } });
    await expect(
      page.locator(".item-editor").getByRole("group", { name: "Reservation" }),
    ).toBeVisible();
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("transport endpoint search limits primary place types by travel method", async ({ page }) => {
  const id = await createEmptyTrip([
    itemForCreate("transport", "2027-04-10", {
      id: "plane-endpoint-search",
      title: "Flight",
      transport: {
        mode: "plane",
        customMode: "",
        from: null,
        to: null,
      },
    }),
  ]);
  try {
    await page.goto(`/trips/${id}`);
    await joinTripAs(page, "Endpoint search editor");
    await page.locator(".itinerary-entry").click({ position: { x: 8, y: 8 } });
    const editor = page.locator(".item-editor");
    const endpointTypes = (label: string) =>
      page
        .locator(`gmp-place-autocomplete[aria-label="${label}"]`)
        .evaluate(
          (element) =>
            (element as HTMLElement & { includedPrimaryTypes?: string[] }).includedPrimaryTypes,
        );
    const travelMethod = editor.getByRole("combobox", { name: /^Travel method/ });
    for (const [method, expectedTypes] of [
      ["Plane", ["airport", "airstrip", "heliport", "international_airport"]],
      ["Train", ["train_station", "transit_station", "subway_station"]],
      ["Bus", ["bus_station", "bus_stop", "transit_station"]],
      ["Ferry", ["ferry_terminal"]],
    ] as const) {
      await travelMethod.click();
      await page
        .getByRole("listbox", { name: "Travel method" })
        .getByRole("option", { name: method, exact: true })
        .click();
      await expect(travelMethod).toHaveAccessibleName(`Travel method: ${method}`);
      await expect.poll(() => endpointTypes("From")).toEqual(expectedTypes);
      await expect.poll(() => endpointTypes("To")).toEqual(expectedTypes);
    }
  } finally {
    await db.delete(trips).where(eq(trips.id, id));
  }
});
