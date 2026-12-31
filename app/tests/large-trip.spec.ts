import { expect, type Page } from "@playwright/test";
import { test } from "./support/fixtures";
import { joinTripAs, openMap } from "./support/planner";

// Recording screenshots and DOM snapshots competes with the frames we measure.
test.use({ trace: "off" });

async function waitForRoutes(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (globalThis as typeof globalThis & { __pacenotesRoutedLegs?: number })
            .__pacenotesRoutedLegs ?? 0,
      ),
    )
    .toBe(499);
  await expect(page.locator(".transport-leg.state-ready").first()).toBeVisible();
  await expect(page.locator(".transport-leg.state-updating")).toHaveCount(0);
}

test("a 500-place trip keeps map overlays stable and changes days promptly", async ({
  page,
  tripId,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "The desktop project runs the interaction benchmark",
  );
  await page.goto(`/trips/${tripId}`);
  await joinTripAs(page, "Performance editor");
  await openMap(page);
  const title = page.getByRole("textbox", { name: "Trip title" });
  await expect(title).toHaveValue("Shared Tokyo plan");
  await waitForRoutes(page);
  const requests = await page.evaluate(
    () =>
      (globalThis as typeof globalThis & { __pacenotesRouteComputes: number })
        .__pacenotesRouteComputes,
  );
  expect(requests).toBeLessThanOrEqual(60);
  await page.waitForTimeout(500);
  const readOverlayConstructions = () =>
    page.evaluate(() => {
      const scope = globalThis as typeof globalThis & {
        __pacenotesMarkerConstructions?: number;
        __pacenotesRoutePolylineConstructions?: number;
      };
      return {
        markers: scope.__pacenotesMarkerConstructions ?? 0,
        polylines: scope.__pacenotesRoutePolylineConstructions ?? 0,
      };
    });
  const overlayConstructions = await readOverlayConstructions();

  await title.fill("Performance map edit");
  await title.press("Enter");
  await page.waitForTimeout(500);
  const constructionsAfterEdit = await readOverlayConstructions();
  expect(constructionsAfterEdit).toEqual(overlayConstructions);
  expect(overlayConstructions.markers).toBeLessThanOrEqual(500);
  expect(overlayConstructions.polylines).toBeLessThanOrEqual(30);

  await title.fill("Shared Tokyo plan");
  await title.press("Enter");
  const responseTime = await page.evaluate(async () => {
    const days = document.querySelectorAll<HTMLButtonElement>(".date-tabs [data-day-tab]");
    const lastDay = days.item(days.length - 1);
    const start = performance.now();
    lastDay.click();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    return performance.now() - start;
  });
  expect(responseTime).toBeLessThanOrEqual(100);
  await expect(page.getByRole("heading", { name: "Sunday, May 9", exact: true })).toBeVisible();
});

test("opening an entry on a 500-place trip paints the inline editor promptly", async ({
  page,
  tripId,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop interaction benchmark");
  await page.goto(`/trips/${tripId}`);
  await joinTripAs(page, "Entry performance editor");
  await waitForRoutes(page);
  const entry = page.locator(".entry-select").first();
  await entry.hover();
  const editor = page.locator(".item-editor");
  const budgetMs = 100;
  for (let attempt = 0; attempt < 2; attempt++) {
    const elapsed = await entry.evaluate(async (button: HTMLButtonElement, budget) => {
      const frame = () => new Promise<number>(requestAnimationFrame);
      const unit = button.closest(".itinerary-unit");
      await frame();
      const start = performance.now();
      button.click();
      // The grid transition starts at zero height, not a fixed number of frames before expansion.
      do {
        await frame();
        const panel = unit?.querySelector(".item-editor");
        if (panel?.getBoundingClientRect().height) {
          return {
            ms: performance.now() - start,
            loading: !!panel.querySelector('[aria-busy="true"]'),
          };
        }
      } while (performance.now() - start < budget);
      throw new Error(`Editor did not expand within ${budget} ms`);
    }, budgetMs);
    expect(elapsed.ms).toBeLessThanOrEqual(budgetMs);
    if (attempt > 0) expect(elapsed.loading).toBe(false);
    const close = editor.getByRole("button", { name: "Close editor" });
    await expect(close).toBeFocused();
    await close.click();
    await expect(editor).toHaveCount(0);
  }
});

test("resizing a 500-place split avoids itinerary recommits", async ({
  page,
  tripId,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Desktop projects run the resize benchmark");
  await page.addInitScript(() => {
    const scope = globalThis as typeof globalThis & {
      __pacenotesTestItineraryProfiler?: {
        count: number;
        onRender: () => void;
      };
    };
    const profiler = {
      count: 0,
      onRender: () => {
        profiler.count += 1;
      },
    };
    scope.__pacenotesTestItineraryProfiler = profiler;
  });
  await page.goto(`/trips/${tripId}`);
  await joinTripAs(page, "Resize performance editor");
  await openMap(page);
  await expect(page.getByRole("textbox", { name: "Trip title" })).toHaveValue("Shared Tokyo plan");
  await waitForRoutes(page);
  await page.waitForTimeout(500);

  const drawer = page.getByRole("button", { name: "Hide itinerary", exact: true });
  const bounds = await drawer.boundingBox();
  if (!bounds) throw new Error("The drawer button is not visible");
  await page.evaluate(() => {
    const panel = document.querySelector(".planner-panel");
    if (!panel) throw new Error("The itinerary panel is not visible");
    const profiler = (
      globalThis as typeof globalThis & {
        __pacenotesTestItineraryProfiler?: { count: number };
      }
    ).__pacenotesTestItineraryProfiler;
    if (!profiler) throw new Error("The itinerary profiler is not available");
    profiler.count = 0;
    let childMutations = 0;
    const frames: number[] = [];
    const observer = new MutationObserver((records) => {
      childMutations += records.reduce(
        (count, record) => count + record.addedNodes.length + record.removedNodes.length,
        0,
      );
    });
    observer.observe(panel, { childList: true, subtree: true });
    let frame = requestAnimationFrame(function measure(time) {
      frames.push(time);
      frame = requestAnimationFrame(measure);
    });
    (
      globalThis as typeof globalThis & {
        __finishResizeProbe?: () => Promise<{
          childMutations: number;
          itineraryCommits: number;
          maxFrameGap: number;
        }>;
      }
    ).__finishResizeProbe = async () => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      cancelAnimationFrame(frame);
      observer.disconnect();
      const gaps = frames.slice(1).map((time, index) => time - (frames[index] ?? time));
      return {
        childMutations,
        itineraryCommits:
          (
            globalThis as typeof globalThis & {
              __pacenotesTestItineraryProfiler?: { count: number };
            }
          ).__pacenotesTestItineraryProfiler?.count ?? 0,
        maxFrameGap: Math.max(0, ...gaps),
      };
    };
  });
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 180, y, { steps: 24 });
  await page.mouse.up();
  const result = await page.evaluate(async () => {
    const scope = globalThis as typeof globalThis & {
      __finishResizeProbe?: () => Promise<{
        childMutations: number;
        itineraryCommits: number;
        maxFrameGap: number;
      }>;
    };
    const finish = scope.__finishResizeProbe;
    delete scope.__finishResizeProbe;
    if (!finish) throw new Error("The resize probe is not available");
    const result = await finish();
    delete (
      globalThis as typeof globalThis & {
        __pacenotesTestItineraryProfiler?: unknown;
      }
    ).__pacenotesTestItineraryProfiler;
    return result;
  });
  expect(result.maxFrameGap).toBeLessThan(80);
  expect(result.itineraryCommits).toBe(0);
  expect(result.childMutations).toBe(0);
});
