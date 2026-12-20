import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { trips } from "../src/db/schema";
import { itemForCreate } from "../src/features/trip/model";
import { test } from "./support/fixtures";
import { joinTripAs } from "./support/planner";
import { createEmptyTrip } from "./support/trips";

test("calendar reload keeps a flexible item below lodging leave time", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Calendar reload coverage runs once");
  const firstDay = "2027-04-10";
  const secondDay = "2027-04-11";
  const lodging = itemForCreate("lodging", firstDay, {
    id: "reload-lodging",
    title: "Reload hotel",
    place: { placeId: "reload-hotel-place" },
    lodging: {
      startDate: firstDay,
      endDate: secondDay,
      leaveTimes: { [secondDay]: "09:00" },
    },
  });
  const flexible = itemForCreate("place", secondDay, {
    id: "reload-flexible",
    title: "Flexible destination",
    startTime: null,
    durationMinutes: 60,
  });
  const id = await createEmptyTrip([lodging, flexible], secondDay);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/trips/${id}?view=calendar#${secondDay}`);
    await joinTripAs(page, "Calendar reload editor");
    const calendar = page.getByRole("region", { name: "Trip calendar" });
    const stay = calendar.locator('[data-calendar-stay-id="reload-lodging"]');
    const block = calendar.locator('[data-calendar-item-id="reload-flexible"]').first();
    const expectBelowLeaveTime = async () => {
      await expect(block.locator("time")).toContainText("Flexible");
      const [stayBox, blockBox] = await Promise.all([stay.boundingBox(), block.boundingBox()]);
      if (!stayBox || !blockBox) throw new Error("Missing reload placement geometry");
      expect(blockBox.y).toBeGreaterThanOrEqual(stayBox.y + stayBox.height - 1);
    };

    await expectBelowLeaveTime();
    await page.reload();
    await expectBelowLeaveTime();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("calendar menu reorders items and shows the leave time", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Calendar menu coverage runs once");
  const dayId = "2027-04-10";
  const first = itemForCreate("place", dayId, {
    id: "calendar-order-first",
    title: "First stop",
    startTime: "09:00",
    durationMinutes: 60,
  });
  const second = itemForCreate("place", dayId, {
    id: "calendar-order-second",
    title: "Second stop",
    startTime: "11:00",
    durationMinutes: 60,
  });
  const lodging = itemForCreate("lodging", dayId, {
    id: "calendar-order-hotel",
    title: "Calendar hotel",
    place: { placeId: "calendar-order-hotel-place" },
    lodging: {
      startDate: dayId,
      endDate: "2027-04-11",
      leaveTimes: { "2027-04-11": "09:30" },
    },
  });
  const nextLodging = itemForCreate("lodging", "2027-04-11", {
    id: "calendar-order-next-hotel",
    title: "Next hotel",
    place: { placeId: "calendar-order-next-hotel-place" },
    lodging: {
      startDate: "2027-04-11",
      endDate: "2027-04-12",
      leaveTimes: { "2027-04-12": "09:00" },
    },
  });
  const followingLodging = itemForCreate("lodging", "2027-04-12", {
    id: "calendar-order-following-hotel",
    title: "Following hotel",
    place: { placeId: "calendar-order-following-hotel-place" },
    lodging: {
      startDate: "2027-04-12",
      endDate: "2027-04-13",
      leaveTimes: { "2027-04-13": "09:00" },
    },
  });
  const id = await createEmptyTrip(
    [first, second, nextLodging, followingLodging, lodging],
    "2027-04-14",
  );
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1.25,
      mobile: false,
    });
    await page.goto(`/trips/${id}?view=calendar#${dayId}`);
    await joinTripAs(page, "Calendar menu editor");
    const calendar = page.getByRole("region", { name: "Trip calendar" });
    await expect(calendar).toBeVisible();

    const stay = calendar.locator('[data-calendar-stay-id="calendar-order-hotel"]');
    const stayTitle = stay.getByText("Stay at Calendar hotel", { exact: true });
    const stayLeaveTime = calendar.locator(
      '[data-calendar-stay-leave-id="calendar-order-hotel"][data-calendar-stay-leave-date="2027-04-11"]',
    );
    await expect(stayTitle).toBeVisible();
    await expect(stayLeaveTime).toBeVisible();
    const stayTitleBox = await stayTitle.boundingBox();
    const stayLeaveTimeBox = await stayLeaveTime.boundingBox();
    if (!stayTitleBox || !stayLeaveTimeBox) throw new Error("Missing stay label geometry");
    expect(stayLeaveTimeBox.y).toBeGreaterThanOrEqual(stayTitleBox.y + stayTitleBox.height);
    const stayHandle = stay.getByRole("button", { name: "Leave at 09:30", exact: true });
    const stayHandleBox = await stayHandle.boundingBox();
    if (!stayHandleBox) throw new Error("Missing stay handle geometry");
    const stayLineY = stayHandleBox.y + stayHandleBox.height / 2;
    const leaveBottom = stayLeaveTimeBox.y + stayLeaveTimeBox.height;
    expect(leaveBottom).toBeLessThanOrEqual(stayLineY);
    expect(stayLineY - leaveBottom).toBeLessThan(8);
    const leaveLabelLayer = await stayLeaveTime.evaluate((label) =>
      Number(getComputedStyle(label).zIndex),
    );
    const allDayLayer = await calendar
      .locator(`[data-calendar-all-day="${dayId}"]`)
      .evaluate((cell) => Number(getComputedStyle(cell).zIndex));
    expect(leaveLabelLayer).toBeGreaterThan(2);
    expect(leaveLabelLayer).toBeLessThan(allDayLayer);
    const hourLines = calendar.locator("[data-calendar-hour-lines]");
    const stayLayering = await Promise.all([
      stay.evaluate((element) => Number(getComputedStyle(element).zIndex)),
      hourLines.evaluate((element) => Number(getComputedStyle(element).zIndex)),
    ]);
    expect(stayLayering[0]).toBeGreaterThan(stayLayering[1] ?? 0);
    await expect(stayLeaveTime).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

    const hoverTrack = calendar.locator(`[data-calendar-track="${dayId}"]`);
    const hoverTrackBox = await hoverTrack.boundingBox();
    if (!hoverTrackBox) throw new Error("Missing hover track geometry");
    await page.mouse.move(
      hoverTrackBox.x + hoverTrackBox.width / 2,
      hoverTrackBox.y + Math.min(100, hoverTrackBox.height / 4),
    );
    const hoverTime = calendar.locator("[data-calendar-hover-time]");
    await expect(hoverTime).toBeVisible();
    const hoverTag = await hoverTime.evaluate((element) => {
      const style = getComputedStyle(element);
      const arrow = getComputedStyle(element, "::after");
      return {
        background: style.backgroundColor,
        borderRadius: style.borderRadius,
        borderWidth: Number.parseFloat(style.borderTopWidth),
        color: style.color,
        fontSize: Number.parseFloat(style.fontSize),
        arrowWidth: Number.parseFloat(arrow.borderLeftWidth),
        arrowContent: arrow.content,
      };
    });
    const hoverTimeGap = await calendar.evaluate((element) => {
      const gutter = element.querySelector("[data-calendar-time-gutter]");
      const label = element.querySelector("[data-calendar-hover-time]");
      if (!gutter || !label) throw new Error("Missing hover time guide geometry");
      const gutterBox = gutter.getBoundingClientRect();
      const labelBox = label.getBoundingClientRect();
      const arrowWidth = Number.parseFloat(getComputedStyle(label, "::before").borderLeftWidth);
      return gutterBox.right - (labelBox.right + arrowWidth);
    });
    const hourFontSize = await calendar
      .locator("[data-calendar-time-gutter] time")
      .first()
      .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    expect(hoverTag).toMatchObject({
      background: "rgb(34, 39, 45)",
      borderRadius: "0px",
      color: "rgb(255, 255, 255)",
    });
    expect(hoverTag.borderWidth).toBeGreaterThan(0);
    expect(hoverTag.fontSize).toBeGreaterThan(hourFontSize);
    expect(hoverTag.arrowWidth).toBeGreaterThan(0);
    expect(hoverTag.arrowContent).not.toBe("none");
    expect(hoverTimeGap).toBeLessThanOrEqual(0);

    const coveredHeader = calendar.locator('[data-calendar-day-header="2027-04-11"]');
    await expect(coveredHeader.getByText("No lodging", { exact: true })).toHaveCount(0);

    const firstLodgingBar = calendar.locator('[data-calendar-lodging-id="calendar-order-hotel"]');
    const nextLodgingBar = calendar.locator(
      '[data-calendar-lodging-id="calendar-order-next-hotel"]',
    );
    const followingLodgingBar = calendar.locator(
      '[data-calendar-lodging-id="calendar-order-following-hotel"]',
    );
    await expect(firstLodgingBar).toHaveCount(1);
    await expect(nextLodgingBar).toHaveCount(1);
    await expect(firstLodgingBar).toHaveAttribute("data-calendar-lodging-lane", "0");
    await expect(nextLodgingBar).toHaveAttribute("data-calendar-lodging-lane", "1");
    await expect(followingLodgingBar).toHaveAttribute("data-calendar-lodging-lane", "0");
    const firstLodgingBox = await firstLodgingBar.boundingBox();
    const nextLodgingBox = await nextLodgingBar.boundingBox();
    const dayHeaderBox = await calendar.locator("header").first().boundingBox();
    if (!firstLodgingBox || !nextLodgingBox || !dayHeaderBox) {
      throw new Error("Missing continued lodging geometry");
    }
    expect(firstLodgingBox.width).toBeGreaterThan(dayHeaderBox.width * 1.8);
    expect(firstLodgingBox.y).toBeLessThan(nextLodgingBox.y);
    const endDateHeader = calendar.locator('[data-calendar-day-header="2027-04-12"]');
    const finalDateHeader = calendar.locator('[data-calendar-day-header="2027-04-13"]');
    const endDateHeaderBox = await endDateHeader.boundingBox();
    const finalDateHeaderBox = await finalDateHeader.boundingBox();
    const nextLodgingEndBox = await nextLodgingBar.boundingBox();
    const finalAllDayBox = await calendar
      .locator('[data-calendar-all-day="2027-04-13"]')
      .boundingBox();
    const finalTrackBox = await calendar
      .locator('[data-calendar-track="2027-04-13"]')
      .boundingBox();
    const nextLodgingMargin = await nextLodgingBar.evaluate((bar) =>
      Number.parseFloat(getComputedStyle(bar).marginRight),
    );
    if (
      !endDateHeaderBox ||
      !finalDateHeaderBox ||
      !nextLodgingEndBox ||
      !finalAllDayBox ||
      !finalTrackBox
    ) {
      throw new Error("Missing lodging end geometry");
    }
    expect(finalAllDayBox.x).toBeCloseTo(finalDateHeaderBox.x, 0);
    expect(finalAllDayBox.width).toBeCloseTo(finalDateHeaderBox.width, 0);
    expect(finalTrackBox.x).toBeCloseTo(finalDateHeaderBox.x, 0);
    expect(finalTrackBox.width).toBeCloseTo(finalDateHeaderBox.width, 0);
    expect(
      endDateHeaderBox.x +
        endDateHeaderBox.width -
        nextLodgingMargin -
        (nextLodgingEndBox.x + nextLodgingEndBox.width),
    ).toBeCloseTo(0, 0);
    expect(nextLodgingEndBox.x + nextLodgingEndBox.width).toBeLessThan(finalDateHeaderBox.x);
    await firstLodgingBar.scrollIntoViewIfNeeded();
    const lodgingDragPoint = await firstLodgingBar.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const x = bounds.left + bounds.width * 0.7;
      const y = bounds.top + bounds.height / 2;
      const hit = document.elementFromPoint(x, y);
      return {
        x,
        y,
        cursor: hit instanceof Element ? getComputedStyle(hit).cursor : "",
      };
    });
    expect(lodgingDragPoint.cursor).toBe("pointer");

    const lodgingActionMenu = page.getByRole("menu", {
      name: "Calendar actions for Calendar hotel",
    });
    for (const lodgingSurface of [firstLodgingBar, stay]) {
      await lodgingSurface.click({ button: "right" });
      await expect(lodgingActionMenu.getByRole("menuitem")).toHaveText([
        "Edit",
        "Duplicate",
        "Delete",
      ]);
      await page.keyboard.press("Escape");
    }

    const block = calendar.locator('[data-calendar-item-id="calendar-order-first"]').first();
    await block.click({ button: "right" });
    const actionMenu = page.getByRole("menu", {
      name: "Calendar actions for First stop",
    });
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
      "Move First stop up",
      "Move First stop down",
      "Edit",
      "Duplicate",
      "15 minutes longer",
      "15 minutes shorter",
      "Make flexible",
      "Delete",
    ]);
    const iconButtons = actionButtons.filter({ hasNotText: /\S/ });
    await expect(iconButtons).toHaveCount(6);
    const iconButtonTops = await iconButtons.evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().top),
    );
    expect(Math.max(...iconButtonTops) - Math.min(...iconButtonTops)).toBeLessThan(1);

    const moveUp = actionMenu.getByRole("menuitem", {
      name: "Move First stop up",
      exact: true,
    });
    const moveDown = actionMenu.getByRole("menuitem", {
      name: "Move First stop down",
      exact: true,
    });
    await expect(moveUp).toBeDisabled();
    await expect(moveDown).toBeEnabled();
    await moveDown.click();
    await block.click({ button: "right" });
    await expect(
      actionMenu.getByRole("menuitem", {
        name: "Move First stop down",
        exact: true,
      }),
    ).toBeDisabled();
    await expect(
      actionMenu.getByRole("menuitem", {
        name: "Move First stop up",
        exact: true,
      }),
    ).toBeEnabled();
    await page.keyboard.press("Escape");
    await page.mouse.move(lodgingDragPoint.x, lodgingDragPoint.y);
    await page.mouse.down();
    await page.mouse.move(lodgingDragPoint.x + dayHeaderBox.width, lodgingDragPoint.y, {
      steps: 4,
    });
    await expect(calendar.locator("[data-calendar-lodging-drag-proxy]")).toBeVisible();
    await expect(calendar.locator("[data-calendar-lodging-preview]")).toHaveAttribute(
      "data-start-date",
      "2027-04-11",
    );
    const previewBox = await calendar.locator("[data-calendar-lodging-preview]").boundingBox();
    const otherLodgingBoxes = await Promise.all([
      nextLodgingBar.boundingBox(),
      followingLodgingBar.boundingBox(),
    ]);
    if (!previewBox || otherLodgingBoxes.some((box) => !box)) {
      throw new Error("Missing lodging preview geometry");
    }
    const previewOverlapsLodging = otherLodgingBoxes.some(
      (box) =>
        box &&
        previewBox.x < box.x + box.width &&
        previewBox.x + previewBox.width > box.x &&
        previewBox.y < box.y + box.height &&
        previewBox.y + previewBox.height > box.y,
    );
    expect(previewOverlapsLodging).toBe(false);
    await page.mouse.up();
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("calendar colors the full stay when departure conflicts", async ({ page }) => {
  const dayId = "2027-04-10";
  const lodging = itemForCreate("lodging", dayId, {
    id: "conflict-hotel",
    title: "Conflict hotel",
    place: { placeId: "conflict-hotel-place" },
    lodging: {
      startDate: dayId,
      endDate: "2027-04-11",
      leaveTimes: { "2027-04-11": "10:45" },
    },
  });
  const overlappingPlace = itemForCreate("place", "2027-04-11", {
    id: "conflict-breakfast",
    title: "Overlapping breakfast",
    place: { placeId: "conflict-breakfast-place" },
    startTime: "10:00",
    durationMinutes: 60,
  });
  const id = await createEmptyTrip([lodging, overlappingPlace], "2027-04-11");
  try {
    await page.goto(`/trips/${id}?view=calendar#2027-04-11`);
    await joinTripAs(page, "Calendar conflict editor");
    const stay = page.locator('[data-calendar-stay-id="conflict-hotel"]');
    await expect(stay).toHaveAttribute("data-calendar-stay-conflict", "true");
    const hours = page.locator("[data-calendar-hour-lines]");
    await hours.evaluate((canvas) => {
      canvas.parentElement?.style.setProperty("--calendar-track-height", "1001px");
    });
    // The hour grid and stay must resize together. Check the intended pixel before
    // the browser quantizes CSS layout units on fractional-density displays.
    await expect
      .poll(() =>
        stay.evaluate((element) => {
          const track = element.parentElement;
          if (!track || !(element instanceof HTMLElement)) throw new Error("Missing stay track");
          const { top, height } = track.getBoundingClientRect();
          const departure = top + (height * (4 * 60 + 45)) / (24 * 60);
          const expected = Math.round(departure * devicePixelRatio);
          const edge = (top + Number.parseFloat(element.style.height)) * devicePixelRatio;
          return {
            height,
            aligned: Math.abs(edge - expected) < 0.01,
            painted:
              Math.round(element.getBoundingClientRect().bottom * devicePixelRatio) === expected,
          };
        }),
      )
      .toEqual({ height: 1001, aligned: true, painted: true });
    await hours.evaluate((canvas) => {
      canvas.parentElement?.style.removeProperty("--calendar-track-height");
    });
    const appearance = await stay.evaluate((element) => {
      const original = getComputedStyle(element);
      const color = original.color;
      const backgroundColor = original.backgroundColor;
      const backgroundImage = original.backgroundImage;
      const dangerProbe = document.createElement("span");
      dangerProbe.style.color = "var(--color-danger)";
      element.append(dangerProbe);
      const danger = getComputedStyle(dangerProbe).color;
      dangerProbe.remove();
      const htmlElement = element as HTMLElement;
      htmlElement.style.color = "rgb(0, 0, 255)";
      const changed = getComputedStyle(element);
      const changedBackgroundColor = changed.backgroundColor;
      const changedBackgroundImage = changed.backgroundImage;
      htmlElement.style.removeProperty("color");
      return {
        color,
        danger,
        backgroundColor,
        backgroundImage,
        changedBackgroundColor,
        changedBackgroundImage,
      };
    });
    expect(appearance.color).toBe(appearance.danger);
    expect(appearance.backgroundColor).not.toBe(appearance.changedBackgroundColor);
    expect(appearance.backgroundImage).not.toBe(appearance.changedBackgroundImage);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});

test("calendar blocks travel before lodging leave time", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Calendar lodging conflict coverage runs once");
  const firstDay = "2027-04-10";
  const secondDay = "2027-04-11";
  const lodging = itemForCreate("lodging", firstDay, {
    id: "calendar-conflict-hotel",
    title: "Conflict hotel",
    place: { placeId: "calendar-conflict-hotel-place" },
    lodging: {
      startDate: firstDay,
      endDate: secondDay,
      leaveTimes: { [secondDay]: "09:00" },
    },
  });
  const early = itemForCreate("place", secondDay, {
    id: "calendar-conflict-early",
    title: "Early stop",
    place: { placeId: "calendar-conflict-early-place" },
    startTime: "08:30",
    durationMinutes: 60,
  });
  const id = await createEmptyTrip([lodging, early], secondDay);
  try {
    await page.goto(`/trips/${id}?view=calendar#${secondDay}`);
    await joinTripAs(page, "Calendar conflict editor");
    const calendar = page.getByRole("region", { name: "Trip calendar" });
    const track = calendar.locator(`[data-calendar-track="${secondDay}"]`);
    const stay = track.locator(
      '[data-calendar-stay-id="calendar-conflict-hotel"][data-calendar-stay-conflict="true"]',
    );
    await expect(stay).toBeVisible();
    await expect(track.locator("[data-calendar-route-leg]")).toHaveCount(0);
    const lineColors = await stay.evaluate((element) => {
      const danger = getComputedStyle(element).getPropertyValue("--danger");
      const probe = document.createElement("span");
      probe.style.color = danger;
      document.body.append(probe);
      const normalizedDanger = getComputedStyle(probe).color;
      probe.remove();
      return {
        line: getComputedStyle(element).borderBottomColor,
        danger: normalizedDanger,
      };
    });
    expect(lineColors.line).toBe(lineColors.danger);
    await expect(
      track.locator(
        '[data-calendar-stay-leave-id="calendar-conflict-hotel"][data-calendar-stay-leave-date="2027-04-11"]',
      ),
    ).toHaveCSS("color", lineColors.danger);
  } finally {
    await page.goto("/");
    await db.delete(trips).where(eq(trips.id, id));
  }
});
