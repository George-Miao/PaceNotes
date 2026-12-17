import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { createEmptyTrip } from "./support/trips";

test("calendar view schedules items and shows the calendar on mobile", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Calendar interaction coverage runs once");
  const dayId = "2027-04-10";
  const timed = itemForCreate("place", dayId, {
    id: "calendar-museum",
    title: "Morning museum",
    startTime: "09:00",
    durationMinutes: 60,
  });
  const timedSecond = itemForCreate("place", dayId, {
    id: "calendar-lunch",
    title: "Lunch",
    startTime: "11:00",
    durationMinutes: 60,
  });
  const note = itemForCreate("note", dayId, {
    id: "calendar-note",
    title: "Bring tickets",
    details: "Meet by the **east entrance**.",
  });
  const lodging = itemForCreate("lodging", dayId, {
    id: "calendar-hotel",
    title: "City hotel",
    place: { placeId: "calendar-hotel-place" },
    lodging: {
      startDate: dayId,
      endDate: "2027-04-11",
      leaveTimes: { "2027-04-11": "09:30" },
    },
  });
  const id = await createEmptyTrip([note, timed, timedSecond, lodging], "2027-04-14");
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/trips/${id}?view=calendar#${dayId}`);
    const tripmate = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await tripmate.getByRole("textbox", { name: "New tripmate" }).fill("Calendar editor");
    await tripmate.getByRole("button", { name: "Create tripmate" }).click();
    await expect(tripmate).toHaveCount(0);
    const controls = page
      .locator(".planner-header")
      .getByRole("group", { name: "Itinerary / Calendar / Expenses" });
    const calendarButton = controls.getByRole("button", { name: "Calendar", exact: true });
    const itineraryButton = controls.getByRole("button", { name: "Itinerary", exact: true });
    const calendar = page.getByRole("region", { name: "Trip calendar" });
    await expect(calendarButton).toHaveAttribute("aria-pressed", "true");
    await expect(calendar).toBeVisible();
    await expect(calendar.getByRole("button", { name: "Bring tickets" })).toBeVisible();
    const noteButton = calendar.getByRole("button", { name: "Bring tickets" });
    await noteButton.hover();
    const noteTooltip = calendar.getByRole("tooltip");
    await expect(noteTooltip).toHaveText("Meet by the east entrance.");
    await expect(noteTooltip.locator("strong")).toHaveText("east entrance");
    await expect(noteTooltip).toBeVisible();
    expect(
      await noteTooltip.evaluate((element) => {
        const pointerEvents = element.style.pointerEvents;
        element.style.pointerEvents = "auto";
        const bounds = element.getBoundingClientRect();
        const hit = document.elementFromPoint(
          bounds.left + bounds.width / 2,
          bounds.top + bounds.height / 2,
        );
        element.style.pointerEvents = pointerEvents;
        return hit === element || element.contains(hit);
      }),
    ).toBe(true);
    const stay = calendar.locator('[data-calendar-stay-id="calendar-hotel"]');
    await expect(stay).toBeVisible();
    const stayTitle = stay.getByText("Stay at City hotel", { exact: true });
    const stayLeaveTime = calendar.locator(
      '[data-calendar-stay-leave-id="calendar-hotel"][data-calendar-stay-leave-date="2027-04-11"]',
    );
    const stayTitleBox = await stayTitle.boundingBox();
    const stayLeaveTimeBox = await stayLeaveTime.boundingBox();
    if (!stayTitleBox || !stayLeaveTimeBox) throw new Error("Missing stay label geometry");
    expect(stayLeaveTimeBox.y).toBeGreaterThanOrEqual(stayTitleBox.y + stayTitleBox.height);
    const lodgingButton = calendar.getByRole("button", { name: "City hotel", exact: true }).first();
    await expect(lodgingButton).toBeVisible();
    const lodgingIconBox = await lodgingButton.locator("svg").boundingBox();
    const lodgingTitleBox = await lodgingButton.locator("span").boundingBox();
    if (!lodgingIconBox || !lodgingTitleBox) {
      throw new Error("Missing lodging label geometry");
    }
    expect(lodgingIconBox.y + lodgingIconBox.height / 2).toBeCloseTo(
      lodgingTitleBox.y + lodgingTitleBox.height / 2,
      0,
    );

    const mapViewButton = page
      .getByRole("group", { name: "Planner view" })
      .getByRole("button", { name: "Map", exact: true });
    await mapViewButton.click();
    await expect(mapViewButton).toHaveAttribute("aria-pressed", "false");
    const lodgingSegments = calendar.locator('[data-calendar-lodging-id="calendar-hotel"]');
    await expect(lodgingSegments).toHaveCount(1);
    const lodgingDayBox = await calendar.locator("header").first().boundingBox();
    const originalLodgingBox = await lodgingSegments.first().boundingBox();
    if (!lodgingDayBox || !originalLodgingBox) {
      throw new Error("Missing lodging drag geometry");
    }
    const lodgingStartX = originalLodgingBox.x + originalLodgingBox.width / 2;
    const lodgingStartY = originalLodgingBox.y + originalLodgingBox.height / 2;
    await page.mouse.move(lodgingStartX, lodgingStartY);
    await page.mouse.down();
    await page.mouse.move(lodgingStartX + lodgingDayBox.width * 2, lodgingStartY, {
      steps: 4,
    });
    const lodgingProxy = calendar.locator("[data-calendar-lodging-drag-proxy]");
    const lodgingTarget = calendar.locator("[data-calendar-lodging-preview]");
    await expect(lodgingProxy).toBeVisible();
    await expect(lodgingTarget).toContainText("2 days");
    await expect(lodgingTarget).toHaveAttribute("data-start-date", "2027-04-12");
    const lodgingProxyBox = await lodgingProxy.boundingBox();
    const lodgingTargetBox = await lodgingTarget.boundingBox();
    if (!lodgingProxyBox || !lodgingTargetBox) {
      throw new Error("Missing lodging preview geometry");
    }
    expect(lodgingProxyBox.x).toBeCloseTo(originalLodgingBox.x + lodgingDayBox.width * 2, 0);
    expect(lodgingTargetBox.width).toBeGreaterThan(lodgingDayBox.width * 1.8);
    expect(
      Number(await lodgingTarget.evaluate((element) => getComputedStyle(element).opacity)),
    ).toBeLessThan(1);
    await page.mouse.up();
    const shiftedLodging = calendar.locator(
      '[data-calendar-lodging-id="calendar-hotel"][data-start-date="2027-04-12"]',
    );
    await shiftedLodging.scrollIntoViewIfNeeded();
    const shiftedLodgingBox = await shiftedLodging.boundingBox();
    if (!shiftedLodgingBox) throw new Error("Missing shifted lodging geometry");
    const shiftedLodgingButton = shiftedLodging.getByRole("button", {
      name: "City hotel",
      exact: true,
    });
    const shiftedLodgingButtonBox = await shiftedLodgingButton.boundingBox();
    if (!shiftedLodgingButtonBox) throw new Error("Missing shifted lodging button geometry");
    const shiftedStartX = shiftedLodgingButtonBox.x + shiftedLodgingButtonBox.width / 2;
    const shiftedStartY = shiftedLodgingButtonBox.y + shiftedLodgingButtonBox.height / 2;
    await page.mouse.move(shiftedStartX, shiftedStartY);
    await page.mouse.down();
    await page.mouse.move(shiftedStartX - lodgingDayBox.width, shiftedStartY, { steps: 4 });
    await expect(lodgingTarget).toHaveAttribute("data-start-date", "2027-04-11");
    await expect(shiftedLodging).toBeHidden();
    const oneDayLeftProxyBox = await lodgingProxy.boundingBox();
    if (!oneDayLeftProxyBox) throw new Error("Missing one-day-left lodging proxy geometry");
    expect(oneDayLeftProxyBox.x).toBeCloseTo(shiftedLodgingBox.x - lodgingDayBox.width, 0);
    await page.mouse.move(shiftedStartX - lodgingDayBox.width * 2, shiftedStartY, {
      steps: 4,
    });
    await expect(lodgingTarget).toHaveAttribute("data-start-date", "2027-04-10");
    const twoDaysLeftProxyBox = await lodgingProxy.boundingBox();
    if (!twoDaysLeftProxyBox) throw new Error("Missing two-days-left lodging proxy geometry");
    expect(twoDaysLeftProxyBox.x).toBeCloseTo(shiftedLodgingBox.x - lodgingDayBox.width * 2, 0);
    await page.mouse.move(shiftedStartX - lodgingDayBox.width, shiftedStartY, { steps: 4 });
    await page.mouse.up();
    await expect(
      calendar.locator('[data-calendar-lodging-id="calendar-hotel"][data-start-date="2027-04-10"]'),
    ).toHaveCount(0);
    await expect(
      calendar.locator('[data-calendar-lodging-id="calendar-hotel"][data-start-date="2027-04-11"]'),
    ).toBeVisible();

    const checkInHandle = calendar.getByRole("button", {
      name: "Change check-in for City hotel",
    });
    await checkInHandle.scrollIntoViewIfNeeded();
    const checkInBox = await checkInHandle.boundingBox();
    if (!checkInBox) throw new Error("Missing lodging check-in handle geometry");
    const checkInBlockBox = await checkInHandle.locator("..").boundingBox();
    if (!checkInBlockBox) throw new Error("Missing lodging check-in block geometry");
    expect(checkInBox.x - checkInBlockBox.x).toBeLessThanOrEqual(3);
    expect(Math.abs(checkInBox.y - checkInBlockBox.y)).toBeLessThanOrEqual(3);
    expect(
      Math.abs(checkInBox.y + checkInBox.height - (checkInBlockBox.y + checkInBlockBox.height)),
    ).toBeLessThanOrEqual(3);
    const lodgingBackground = await checkInHandle
      .locator("..")
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    await page.mouse.move(
      checkInBox.x + checkInBox.width / 2,
      checkInBox.y + checkInBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      checkInBox.x + checkInBox.width / 2 - lodgingDayBox.width,
      checkInBox.y + checkInBox.height / 2,
      { steps: 4 },
    );
    const resizeGuide = calendar.locator("[data-calendar-lodging-resize-guide]");
    const lodgingResizeTargets = calendar.locator('[data-calendar-lodging-preview="true"]');
    await expect(resizeGuide).toBeVisible();
    await expect(lodgingResizeTargets).toHaveCount(1);
    await expect(lodgingResizeTargets).toHaveAttribute("data-start-date", "2027-04-10");
    await expect(lodgingResizeTargets).toHaveCSS("background-color", lodgingBackground);
    await expect(lodgingResizeTargets).toContainText("3 days");
    expect(
      await resizeGuide.evaluate((element) => Number(getComputedStyle(element).zIndex)),
    ).toBeLessThan(
      await lodgingResizeTargets
        .first()
        .evaluate((element) => Number(getComputedStyle(element).zIndex)),
    );
    await expect(lodgingResizeTargets).toHaveAttribute("data-end-date", "2027-04-12");
    const resizeGuideBox = await resizeGuide.boundingBox();
    if (!resizeGuideBox) throw new Error("Missing lodging resize guide geometry");
    const resizeLodgingBox = await lodgingResizeTargets.first().boundingBox();
    if (!resizeLodgingBox) throw new Error("Missing lodging resize preview geometry");
    expect(
      Math.abs(resizeGuideBox.y - (resizeLodgingBox.y + resizeLodgingBox.height)),
    ).toBeLessThanOrEqual(3);
    expect(resizeGuideBox.width).toBeGreaterThan(lodgingDayBox.width * 1.8);
    expect(resizeGuideBox.height).toBeLessThan(4);
    await page.mouse.up();
    await expect(
      calendar.locator('[data-calendar-lodging-id="calendar-hotel"][data-start-date="2027-04-10"]'),
    ).toBeVisible();

    const checkOutHandle = calendar.getByRole("button", {
      name: "Change check-out for City hotel",
    });
    await checkOutHandle.scrollIntoViewIfNeeded();
    const checkOutBox = await checkOutHandle.boundingBox();
    if (!checkOutBox) throw new Error("Missing lodging check-out handle geometry");
    const checkOutBlockBox = await checkOutHandle.locator("..").boundingBox();
    if (!checkOutBlockBox) throw new Error("Missing lodging check-out block geometry");
    expect(
      Math.abs(checkOutBox.x + checkOutBox.width - (checkOutBlockBox.x + checkOutBlockBox.width)),
    ).toBeLessThanOrEqual(3);
    expect(Math.abs(checkOutBox.y - checkOutBlockBox.y)).toBeLessThanOrEqual(3);
    expect(
      Math.abs(checkOutBox.y + checkOutBox.height - (checkOutBlockBox.y + checkOutBlockBox.height)),
    ).toBeLessThanOrEqual(3);
    await page.mouse.move(
      checkOutBox.x + checkOutBox.width / 2,
      checkOutBox.y + checkOutBox.height / 2,
    );
    await page.mouse.down();
    const calendarBox = await calendar.boundingBox();
    if (!calendarBox) throw new Error("Missing calendar geometry");
    await page.mouse.move(
      calendarBox.x + calendarBox.width + 200,
      checkOutBox.y + checkOutBox.height / 2,
      { steps: 4 },
    );
    await expect(resizeGuide).toBeVisible();
    const clippedGuideBox = await resizeGuide.boundingBox();
    if (!clippedGuideBox) throw new Error("Missing clipped lodging resize guide geometry");
    expect(clippedGuideBox.x + clippedGuideBox.width).toBeLessThanOrEqual(
      calendarBox.x + calendarBox.width + 1,
    );
    await page.mouse.move(
      checkOutBox.x + checkOutBox.width / 2 - lodgingDayBox.width,
      checkOutBox.y + checkOutBox.height / 2,
      { steps: 4 },
    );
    await expect(resizeGuide).toBeVisible();
    await expect(lodgingResizeTargets).toHaveCount(1);
    await expect(lodgingResizeTargets).toHaveAttribute("data-end-date", "2027-04-11");
    await expect(lodgingResizeTargets).toContainText("2 days");
    await expect(
      calendar.locator('[data-calendar-lodging-id="calendar-hotel"][data-end-date="2027-04-12"]'),
    ).toHaveCount(0);
    await page.mouse.up();
    await expect(
      calendar.locator('[data-calendar-lodging-id="calendar-hotel"][data-end-date="2027-04-12"]'),
    ).toHaveCount(0);
    const extendedCheckOutHandle = calendar.getByRole("button", {
      name: "Change check-out for City hotel",
    });
    await extendedCheckOutHandle.scrollIntoViewIfNeeded();
    const extendedCheckOutBox = await extendedCheckOutHandle.boundingBox();
    if (!extendedCheckOutBox) throw new Error("Missing extended check-out handle geometry");
    expect(extendedCheckOutBox.width).toBeGreaterThanOrEqual(12);
    await page.mouse.move(
      extendedCheckOutBox.x + extendedCheckOutBox.width / 2,
      extendedCheckOutBox.y + extendedCheckOutBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      extendedCheckOutBox.x + extendedCheckOutBox.width / 2 + lodgingDayBox.width,
      extendedCheckOutBox.y + extendedCheckOutBox.height / 2,
      { steps: 4 },
    );
    await expect(resizeGuide).toBeVisible();
    await expect(lodgingResizeTargets).toHaveCount(1);
    await expect(lodgingResizeTargets).toHaveAttribute("data-end-date", "2027-04-12");
    await expect(lodgingResizeTargets).toContainText("3 days");
    await page.mouse.up();
    await expect(
      calendar.locator('[data-calendar-lodging-id="calendar-hotel"][data-end-date="2027-04-12"]'),
    ).toBeVisible();

    await mapViewButton.click();
    await expect(mapViewButton).toHaveAttribute("aria-pressed", "true");
    const calendarScroller = calendar.locator(":scope > div").first();
    const firstDayHeader = calendar.locator("header").first();
    const allDayLabel = calendar.getByText("All day", { exact: true });
    const plannerPanel = calendar.locator("xpath=..");
    await calendarScroller.evaluate((element) => {
      element.scrollTop = 300;
      element.scrollLeft = 0;
    });
    await plannerPanel.evaluate((element) => {
      element.scrollTop = 300;
    });
    const panelScrollTop = await plannerPanel.evaluate((element) => element.scrollTop);
    const panelBox = await plannerPanel.boundingBox();
    const scrollerBox = await calendarScroller.boundingBox();
    const headerBox = await firstDayHeader.boundingBox();
    const allDayLabelBox = await allDayLabel.boundingBox();
    if (!scrollerBox || !panelBox || !headerBox || !allDayLabelBox) {
      throw new Error("Missing sticky calendar header geometry");
    }
    expect(panelScrollTop).toBe(0);
    expect(scrollerBox.y).toBeCloseTo(panelBox.y, 0);
    expect(headerBox.y).toBeCloseTo(scrollerBox.y, 0);
    expect(allDayLabelBox.y).toBeCloseTo(headerBox.y + headerBox.height, 0);
    await calendarScroller.evaluate((element) => {
      element.scrollLeft = 180;
    });
    const horizontalScrollLeft = await calendarScroller.evaluate((element) => element.scrollLeft);
    const horizontallyScrolledAllDayLabelBox = await allDayLabel.boundingBox();
    if (!horizontallyScrolledAllDayLabelBox) {
      throw new Error("Missing horizontally scrolled all-day label geometry");
    }
    expect(horizontalScrollLeft).toBeGreaterThan(0);
    expect(horizontallyScrolledAllDayLabelBox.x).toBeCloseTo(allDayLabelBox.x, 0);
    expect(horizontallyScrolledAllDayLabelBox.y).toBeCloseTo(allDayLabelBox.y, 0);
    const scrolledLodgingBox = await calendar
      .locator('[data-calendar-lodging-id="calendar-hotel"]')
      .first()
      .boundingBox();
    if (!scrolledLodgingBox) throw new Error("Missing scrolled lodging geometry");
    const gutterCoversLodging = await allDayLabel.evaluate(
      (label, point) => label.contains(document.elementFromPoint(point.x, point.y)),
      {
        x: horizontallyScrolledAllDayLabelBox.x + horizontallyScrolledAllDayLabelBox.width / 2,
        y: scrolledLodgingBox.y + scrolledLodgingBox.height / 2,
      },
    );
    expect(gutterCoversLodging).toBe(true);
    await calendarScroller.evaluate((element) => {
      element.scrollTop = 0;
      element.scrollLeft = 0;
    });
    const centeredDayHeader = calendar.locator('[data-calendar-day-header="2027-04-12"]');
    await expect(centeredDayHeader.getByRole("button")).toHaveCount(0);
    await expect(centeredDayHeader).toHaveCSS("cursor", "default");
    await page.getByRole("button", { name: /Mon\s+12/i }).click();
    await expect
      .poll(async () =>
        calendarScroller.evaluate((element) => {
          const header = element.querySelector<HTMLElement>(
            '[data-calendar-day-header="2027-04-12"]',
          );
          if (!header) return Number.POSITIVE_INFINITY;
          const expected = Math.min(
            element.scrollWidth - element.clientWidth,
            Math.max(0, header.offsetLeft - (element.clientWidth - header.offsetWidth) / 2),
          );
          return Math.abs(element.scrollLeft - expected);
        }),
      )
      .toBeLessThan(1);

    const block = calendar.locator('[data-calendar-item-id="calendar-museum"]').first();
    await expect(block).toContainText("09:00 - 10:00");
    const blockButton = block.getByRole("button", { name: "Morning museum", exact: true });
    await expect(blockButton.locator("svg")).toBeVisible();
    await blockButton.focus();
    await blockButton.press("ArrowDown");
    await expect(block).toContainText("09:15 - 10:15");

    const blockBox = await block.boundingBox();
    if (!blockBox) throw new Error("Missing calendar block geometry");
    const pointerX = blockBox.x + blockBox.width / 2;
    const pointerY = blockBox.y + blockBox.height / 2 + 80;
    await page.mouse.move(pointerX, blockBox.y + blockBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(pointerX, pointerY, { steps: 4 });
    const dragProxy = calendar.locator("[data-calendar-drag-proxy]");
    const dropPreview = calendar.locator("[data-calendar-drop-preview]");
    await expect(dragProxy).toBeVisible();
    await expect(dropPreview).toBeVisible();
    const dragProxyBox = await dragProxy.boundingBox();
    if (!dragProxyBox) throw new Error("Missing calendar drag proxy geometry");
    expect(Math.abs(dragProxyBox.y + dragProxyBox.height / 2 - pointerY)).toBeLessThan(4);
    const dropPreviewBox = await dropPreview.boundingBox();
    if (!dropPreviewBox) throw new Error("Missing calendar drop preview geometry");
    expect(Math.abs(dropPreviewBox.y + dropPreviewBox.height / 2 - pointerY)).toBeLessThan(16);
    expect(
      Number(await dropPreview.evaluate((element) => getComputedStyle(element).opacity)),
    ).toBeLessThan(1);
    await page.mouse.up();
    await expect(dragProxy).toBeHidden();
    await expect(dropPreview).toBeHidden();
    await expect(block).not.toContainText("09:15 - 10:15");

    const movedBlockBox = await block.boundingBox();
    if (!movedBlockBox) throw new Error("Missing moved calendar block geometry");
    const earlierPointerX = movedBlockBox.x + 4;
    const earlierPointerY = movedBlockBox.y + movedBlockBox.height / 2;
    await page.mouse.move(earlierPointerX, earlierPointerY);
    await page.mouse.down();
    await page.mouse.move(earlierPointerX, earlierPointerY - 80, { steps: 4 });
    await expect(dragProxy).toBeVisible();
    await expect(dropPreview).toBeVisible();
    await page.mouse.up();
    await expect(block).toContainText("09:15 - 10:15");
    await blockButton.click();
    const calendarEditor = calendar.locator(".item-editor");
    await expect(block).toHaveAttribute("data-calendar-selected", "true");
    await expect(calendarEditor).toBeVisible();
    await calendarEditor.getByRole("button", { name: "Close editor" }).click();
    await expect(calendarEditor).toBeHidden();
    await block.click({ button: "right" });
    const editMenu = page.getByRole("menu", {
      name: "Calendar actions for Morning museum",
    });
    await editMenu.getByRole("menuitem", { name: "Edit", exact: true }).click();
    await expect(calendarEditor).toBeVisible();
    await expect(calendarEditor).toHaveCSS("opacity", "1");
    const calendarScrollerWithEditorBox = await calendarScroller.boundingBox();
    const calendarEditorBox = await calendarEditor.boundingBox();
    if (!calendarScrollerWithEditorBox || !calendarEditorBox) {
      throw new Error("Missing calendar editor geometry");
    }
    expect(calendarEditorBox.y).toBeGreaterThanOrEqual(
      calendarScrollerWithEditorBox.y + calendarScrollerWithEditorBox.height - 1,
    );
    await calendarEditor.getByRole("button", { name: "Close editor" }).click();
    await expect(calendarEditor).toBeHidden();
    const secondBlock = calendar.locator('[data-calendar-item-id="calendar-lunch"]').first();
    const secondBlockButton = secondBlock.getByRole("button", { name: "Lunch", exact: true });
    await blockButton.click({ modifiers: ["Control"] });
    await secondBlockButton.click({ modifiers: ["Control"] });
    await expect(block).toHaveAttribute("data-calendar-selected", "true");
    await expect(secondBlock).toHaveAttribute("data-calendar-selected", "true");
    const groupDragBox = await block.boundingBox();
    if (!groupDragBox) throw new Error("Missing group drag geometry");
    await page.mouse.move(
      groupDragBox.x + groupDragBox.width / 2,
      groupDragBox.y + groupDragBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      groupDragBox.x + groupDragBox.width / 2 + lodgingDayBox.width,
      groupDragBox.y + groupDragBox.height / 2,
      { steps: 4 },
    );
    await expect(dropPreview).toHaveCount(2);
    await page.mouse.up();
    const movedGroupTrack = calendar.locator('[data-calendar-track="2027-04-11"]');
    await expect(
      movedGroupTrack.locator('[data-calendar-item-id="calendar-museum"]'),
    ).toBeVisible();
    await expect(movedGroupTrack.locator('[data-calendar-item-id="calendar-lunch"]')).toBeVisible();

    const movedFirstBox = await block.boundingBox();
    const movedSecondBox = await secondBlock.boundingBox();
    const movedTrackBox = await movedGroupTrack.boundingBox();
    if (!movedFirstBox || !movedSecondBox || !movedTrackBox) {
      throw new Error("Missing drag selection geometry");
    }
    const selectionStartX = movedTrackBox.x + 1;
    const selectionStartY = Math.min(movedFirstBox.y, movedSecondBox.y) - 4;
    await page.mouse.click(selectionStartX, selectionStartY);
    await expect(block).toHaveAttribute("data-calendar-selected", "false");
    await expect(secondBlock).toHaveAttribute("data-calendar-selected", "false");
    await page.mouse.move(selectionStartX, selectionStartY);
    await page.mouse.down();
    await page.mouse.move(
      movedTrackBox.x + movedTrackBox.width - 1,
      Math.max(movedFirstBox.y + movedFirstBox.height, movedSecondBox.y + movedSecondBox.height) +
        4,
      { steps: 4 },
    );
    await expect(calendar.locator("[data-calendar-selection-box]")).toBeVisible();
    await expect(block).toHaveAttribute("data-calendar-selected", "true");
    await expect(secondBlock).toHaveAttribute("data-calendar-selected", "true");
    await page.mouse.up();
    await expect(calendar.locator("[data-calendar-selection-box]")).toBeHidden();

    await expect(block.getByRole("button", { name: /Calendar actions/ })).toHaveCount(0);
    await block.click({ button: "right" });
    const actionMenu = page.getByRole("menu", {
      name: "Calendar actions for Morning museum",
    });
    await expect(actionMenu).toBeVisible();
    const actionButtons = actionMenu.getByRole("menuitem");
    await expect(actionButtons).toHaveCount(12);
    expect(
      await actionButtons.evaluateAll((buttons) =>
        buttons.map((button) => button.ariaLabel || button.textContent?.trim()),
      ),
    ).toEqual([
      "Previous day",
      "Next day",
      "15 minutes earlier",
      "15 minutes later",
      "Move Morning museum up",
      "Move Morning museum down",
      "Edit",
      "Duplicate",
      "15 minutes longer",
      "15 minutes shorter",
      "Make flexible",
      "Delete",
    ]);
    expect(await actionButtons.locator("svg").count()).toBe(12);
    expect(
      await actionButtons
        .evaluateAll((buttons) => buttons.slice(0, 6).map((button) => button.textContent?.trim()))
        .then((labels) => labels.every((label) => label === "")),
    ).toBe(true);
    const directionButtonTops = await actionButtons.evaluateAll((buttons) =>
      buttons.slice(0, 6).map((button) => button.getBoundingClientRect().top),
    );
    expect(Math.max(...directionButtonTops) - Math.min(...directionButtonTops)).toBeLessThan(1);
    const moveUpAction = actionMenu.getByRole("menuitem", {
      name: "Move Morning museum up",
      exact: true,
    });
    const moveDownAction = actionMenu.getByRole("menuitem", {
      name: "Move Morning museum down",
      exact: true,
    });
    await expect(moveUpAction).toBeDisabled();
    await expect(moveDownAction).toBeEnabled();
    const nextDayAction = actionMenu.getByRole("menuitem", {
      name: "Next day",
      exact: true,
    });
    expect(
      await nextDayAction.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const hit = document.elementFromPoint(
          bounds.left + bounds.width / 2,
          bounds.top + bounds.height / 2,
        );
        return hit === element || element.contains(hit);
      }),
    ).toBe(true);
    await actionMenu.getByRole("menuitem", { name: "15 minutes longer", exact: true }).click();
    await expect(block).toContainText("09:15 - 10:30");
    await block.click({ button: "right" });
    await actionMenu.getByRole("menuitem", { name: "15 minutes shorter", exact: true }).click();
    await expect(block).toContainText("09:15 - 10:15");
    await block.click({ button: "right" });
    await page.keyboard.press("Escape");
    await expect(actionMenu).toBeHidden();

    const longTapBox = await block.boundingBox();
    if (!longTapBox) throw new Error("Missing calendar block long tap geometry");
    const longTap = {
      pointerId: 91,
      pointerType: "touch",
      isPrimary: true,
      button: 0,
      buttons: 1,
      clientX: longTapBox.x + longTapBox.width / 2,
      clientY: longTapBox.y + longTapBox.height / 2,
    };
    await block.dispatchEvent("pointerdown", longTap);
    await expect(actionMenu).toBeVisible({ timeout: 1_000 });
    await block.dispatchEvent("pointerup", { ...longTap, buttons: 0 });
    await page.getByRole("button", { name: /Sun\s+11/i }).click();
    await expect(actionMenu).toBeHidden();
    await expect(page).toHaveURL(/#2027-04-11$/);
    await block.click({ button: "right" });
    await actionMenu.getByRole("menuitem", { name: "Duplicate", exact: true }).click();
    await expect(actionMenu).toBeHidden();
    const duplicatedBlocks = calendar.getByRole("button", {
      name: "Morning museum",
      exact: true,
    });
    await expect(duplicatedBlocks).toHaveCount(2);
    await expect(duplicatedBlocks.nth(0)).toContainText("09:15 - 10:15");
    await expect(duplicatedBlocks.nth(1)).toContainText("09:15 - 10:15");

    await duplicatedBlocks.nth(1).click({ button: "right" });
    page.once("dialog", async (dialog) => {
      expect(dialog.type()).toBe("confirm");
      await dialog.dismiss();
    });
    await actionMenu.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await expect(duplicatedBlocks).toHaveCount(2);
    await duplicatedBlocks.nth(1).click({ button: "right" });
    page.once("dialog", async (dialog) => dialog.accept());
    await actionMenu.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await expect(duplicatedBlocks).toHaveCount(1);

    const allDayCell = calendar.locator('[data-calendar-all-day="2027-04-14"]');
    await allDayCell.click({ button: "right" });
    const addMenu = page.getByRole("menu", { name: "Add calendar item" });
    await expect(addMenu.getByRole("menuitem")).toHaveCount(1);
    await expect(addMenu.getByRole("menuitem", { name: "Add lodging" })).toBeVisible();
    await addMenu.getByRole("menuitem", { name: "Add lodging" }).click();
    const placeSearch = page.locator(".place-search");
    await expect(placeSearch).toBeVisible();
    await expect(placeSearch.getByRole("heading", { name: "Add lodging" })).toBeVisible();
    await expect(placeSearch.getByLabel("Check-in date")).toHaveValue("2027-04-14");
    await calendar.getByText("All day", { exact: true }).click();
    await expect(placeSearch).toBeHidden();

    const emptyTrack = calendar.locator('[data-calendar-track="2027-04-11"]');
    await emptyTrack.scrollIntoViewIfNeeded();
    const contextPoint = await emptyTrack.evaluate((track) => {
      const bounds = track.getBoundingClientRect();
      const x = bounds.left + bounds.width / 2;
      const firstY = Math.max(0, bounds.top) + 80;
      const lastY = Math.min(window.innerHeight, bounds.bottom) - 20;
      for (let y = firstY; y <= lastY; y += 20) {
        const target = document.elementFromPoint(x, y);
        if (
          target &&
          track.contains(target) &&
          !target.closest("[data-calendar-item-id], [data-calendar-stay-id]")
        ) {
          return { x, y };
        }
      }
      throw new Error("No visible empty calendar space");
    });
    await page.mouse.click(contextPoint.x, contextPoint.y, { button: "right" });
    await expect(addMenu.getByRole("menuitem")).toHaveCount(3);
    const placeMenuBox = await addMenu.boundingBox();
    await addMenu.getByRole("menuitem", { name: "Add place" }).click();
    await expect(placeSearch.getByRole("heading", { name: "Add a place" })).toBeVisible();
    const placeSearchBox = await placeSearch.boundingBox();
    if (!placeMenuBox || !placeSearchBox) throw new Error("Missing place search geometry");
    expect(placeSearchBox.x).toBeCloseTo(placeMenuBox.x, 0);
    expect(placeSearchBox.y).toBeCloseTo(placeMenuBox.y, 0);
    await calendar.getByText("All day", { exact: true }).click();

    await page.mouse.click(contextPoint.x, contextPoint.y, { button: "right" });
    const reservationMenuBox = await addMenu.boundingBox();
    await addMenu.getByRole("menuitem", { name: "Add reservation" }).click();
    await expect(placeSearch.getByRole("heading", { name: "Add reservation" })).toBeVisible();
    await expect(placeSearch.getByLabel("Date")).toHaveValue("2027-04-11");
    await expect(placeSearch.getByLabel("Start time")).not.toHaveValue("");
    const reservationSearchBox = await placeSearch.boundingBox();
    if (!reservationMenuBox || !reservationSearchBox) {
      throw new Error("Missing reservation search geometry");
    }
    expect(reservationSearchBox.x).toBeCloseTo(reservationMenuBox.x, 0);
    expect(reservationSearchBox.y).toBeCloseTo(reservationMenuBox.y, 0);
    await calendar.getByText("All day", { exact: true }).click();

    await page.mouse.click(contextPoint.x, contextPoint.y, { button: "right" });
    await addMenu.getByRole("menuitem", { name: "Add transport" }).click();
    await expect(emptyTrack.locator("[data-calendar-item-id]")).toHaveCount(3);

    await itineraryButton.click();
    await expect(calendar).toBeHidden();
    await expect(page).toHaveURL(/[?&]view=itinerary/);

    await page.setViewportSize({ width: 390, height: 800 });
    await calendarButton.click();
    await expect(page).toHaveURL(/[?&]view=calendar/);
    await expect(calendar).toBeVisible();
    await expect(page.locator(".day-section")).toHaveCount(0);
    expect(
      await calendar.evaluate(
        (element) => element.getBoundingClientRect().width <= window.innerWidth,
      ),
    ).toBe(true);
  } finally {
    if (!page.isClosed()) await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});
