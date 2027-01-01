import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import WebSocket from "ws";
import { listenLocal, startTestIssuer } from "./support/identity-provider";
import { openMap } from "./support/planner";

const browserTimeZone = "Asia/Kathmandu";
test.use({ trace: "off", timezoneId: browserTimeZone });

// The regular browser suite uses a server with sign-in disabled. This test starts a
// separate configured server against the test database and signs in through a real browser.
test("credentials protect external reads, expire on revocation, and never replace browser sign-in", async ({
  page,
  playwright,
}, info) => {
  test.skip(
    info.project.name !== "chromium",
    "The access protocol does not depend on viewport size",
  );
  test.setTimeout(90_000);
  page.setDefaultTimeout(10_000);
  page.setDefaultNavigationTimeout(10_000);
  const issuer = await startTestIssuer();
  const receiver = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
    response.end("Local test client callback");
  });
  const redirect = `${await listenLocal(receiver)}/callback`;
  const portProbe = createServer();
  const origin = await listenLocal(portProbe);
  await portProbe[Symbol.asyncDispose]();
  const app = spawn(process.execPath, [".output/server/index.mjs"], {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: new URL(origin).port,
      RATE_LIMIT_SALT: randomUUID(),
      PACENOTES_EXTERNAL_ENABLED: "true",
      PACENOTES_AUTH_ORIGIN: origin,
      PACENOTES_OIDC_ISSUER: issuer.origin,
      PACENOTES_OIDC_CLIENT_ID: issuer.client,
      PACENOTES_OIDC_CLIENT_SECRET: issuer.secret,
      PACENOTES_OIDC_CLAIM: "groups",
      PACENOTES_OIDC_CLAIM_VALUE: "editors",
    },
    stdio: "ignore",
  });
  const exited = Promise.withResolvers<void>();
  app.once("exit", () => exited.resolve());
  const http = await playwright.request.newContext({ baseURL: origin });
  try {
    await expect
      .poll(async () => (await http.get("/health/ready").catch(() => null))?.status(), {
        timeout: 20_000,
      })
      .toBe(200);
    const tripId = randomBytes(16).toString("base64url");
    for (const path of ["/mcp", "/api/v1/events", "/api/v1/openrpc.json"]) {
      const response = await http.get(path, { headers: { Authorization: `Bearer ${tripId}` } });
      expect(response.status()).toBe(401);
      expect(response.headers()["www-authenticate"]).toContain(
        `${origin}/.well-known/oauth-protected-resource`,
      );
      expect(response.headers()["www-authenticate"]).not.toContain(tripId);
    }
    expect((await http.post("/api/v1/rpc")).status()).toBe(401);
    const localLogin = new URL("/auth/login?returnTo=/auth/account", origin);
    localLogin.hostname = "localhost";
    await page.goto(localLogin.href);
    await expect(page).toHaveURL(`${origin}/auth/account`);
    const request = page.context().request;
    const form = { action: "create", name: "Automation test", days: "1" };
    const csrf = await request.post(`${origin}/auth/account`, {
      headers: { Origin: "https://unrelated.invalid", "X-PaceNotes-Action": "keys" },
      form,
      maxRedirects: 0,
    });
    expect(csrf.status()).toBe(403);
    const createKeys = page.getByRole("region", { name: "Create an API key" });
    const existingKeys = page.getByRole("region", { name: "Existing API keys" });
    await expect(existingKeys.getByText("No API keys yet.")).toBeVisible();
    await createKeys.getByRole("textbox", { name: "Key name" }).fill(form.name);
    await createKeys.getByRole("spinbutton", { name: "Valid for (days)" }).fill(form.days);
    const posted = page.waitForRequest(
      (r) => r.url() === `${origin}/auth/account` && r.method() === "POST",
    );
    await createKeys.getByRole("button", { name: "Create an API key", exact: true }).click();
    expect((await posted).resourceType()).toBe("fetch");
    const key = (await createKeys.locator("#issued-key").textContent())?.trim();
    if (!key) throw new Error("Account page did not show the new key");
    const keyEntry = existingKeys.getByText(form.name, { exact: true });
    await expect(keyEntry).toHaveCount(1);
    await expect(existingKeys.getByRole("button", { name: `Revoke ${form.name}` })).toBeEnabled();
    const expiry = existingKeys.locator("time");
    const instant = await expiry.getAttribute("datetime");
    if (!instant) throw new Error("Missing key expiration");
    const localClock = new Intl.DateTimeFormat("en", {
      timeZone: browserTimeZone,
      hour: "numeric",
      minute: "2-digit",
    }).format(Date.parse(instant));
    await expect(expiry).toContainText(localClock);
    const reloaded = await page.reload();
    expect(reloaded?.request().method()).toBe("GET");
    await expect(keyEntry).toHaveCount(1);
    await expect(expiry).toContainText(localClock);
    expect((await page.content()).includes(key)).toBe(false);
    const resource = await (await http.get("/.well-known/oauth-protected-resource")).json();
    expect(resource.resource).toBe(origin);
    const metadata = await (await http.get("/.well-known/oauth-authorization-server")).json();
    const registration = await http.post(metadata.registration_endpoint, {
      data: {
        client_name: "Test client",
        redirect_uris: [redirect],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      },
    });
    expect(registration.status()).toBe(201);
    const { client_id: clientId } = await registration.json();
    const verifier = randomBytes(40).toString("base64url");
    const authorize = new URL(metadata.authorization_endpoint);
    const state = randomUUID();
    authorize.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirect,
      scope: "pacenotes",
      resource: origin,
      state,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    }).toString();
    await page.goto(authorize.href);
    const allow = page.locator('[name="decision"][value="allow"]');
    await expect(allow).toBeVisible();
    await allow.click();
    await page.waitForURL(`${redirect}*`);
    const callback = new URL(page.url());
    expect(callback.searchParams.get("state")).toBe(state);
    const code = callback.searchParams.get("code");
    if (!code) throw new Error("Missing authorization code");
    const tokenRequest = {
      grant_type: "authorization_code",
      client_id: clientId,
      redirect_uri: redirect,
      resource: origin,
      code,
      code_verifier: verifier,
    };
    const exchanged = await http.post(metadata.token_endpoint, { form: tokenRequest });
    expect(exchanged.status()).toBe(200);
    const tokens = await exchanged.json();
    const renew = {
      grant_type: "refresh_token",
      client_id: clientId,
      resource: origin,
      refresh_token: tokens.refresh_token,
    };
    const refreshed = await http.post(metadata.token_endpoint, { form: renew });
    expect(refreshed.status()).toBe(200);
    const fresh = await refreshed.json();
    expect(fresh.refresh_token !== tokens.refresh_token).toBe(true);
    const rpc = (credential: string, method: string, params: unknown, trip?: string) =>
      http.post("/api/v1/rpc", {
        headers: {
          Authorization: `Bearer ${credential}`,
          ...(trip ? { "X-PaceNotes-Trip-Id": trip } : {}),
        },
        data: { jsonrpc: "2.0", id: 1, method, params },
      });
    const result = await (
      await rpc(key, "trip.create", {
        idempotencyKey: randomUUID(),
        title: "Shared test itinerary",
        startDate: "2027-05-01",
        endDate: "2027-05-14",
        destination: { placeId: "test-place" },
        timeZone: "UTC",
      })
    ).json();
    expect(typeof result.result?.id).toBe("string");
    const trip: string = result.result.id;
    const read = await (
      await rpc(fresh.access_token, "trip.read", { select: { kind: "snapshot" } }, trip)
    ).json();
    expect(read.result.snapshot.id).toBe(trip);
    // The first sync can deliver the dates before the signed-in planner mounts.
    const lastStopId = randomUUID();
    for (const day of ["01", "03", "05", "07", "14"]) {
      const created = await (
        await rpc(
          key,
          "item.create",
          {
            idempotencyKey: randomUUID(),
            item: {
              id: day === "14" ? lastStopId : randomUUID(),
              type: day === "03" ? "reservation" : "note",
              title: `Itinerary day ${day}`,
              dayId: `2027-05-${day}`,
              startTime: day === "03" ? "10:00" : null,
              durationMinutes: day === "03" ? 60 : 0,
              details: day === "03" ? "Museum visit\n\nMeet at the **east entrance**." : "",
              place: null,
              transport: null,
              reservation:
                day === "03" ? { provider: "Private booking", confirmation: "PRIVATE-42" } : null,
              lodging: null,
              travelMode: "WALKING",
            },
          },
          trip,
        )
      ).json();
      expect(created.result?.record.dayId).toBe(`2027-05-${day}`);
    }
    // A full-power external key cannot read live browser collaboration data.
    const syncHandshake = (headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        const peer = new WebSocket(`${origin.replace(/^http/, "ws")}/sync`, {
          origin,
          headers,
          handshakeTimeout: 5_000,
        });
        peer.once("unexpected-response", (_request, response) => {
          resolve(response.statusCode ?? 0);
          response.destroy();
          peer.terminate();
        });
        peer.once("open", () => {
          peer.close();
          resolve(101);
        });
        peer.once("error", reject);
      });
    expect([401, 403]).toContain(await syncHandshake({ Authorization: `Bearer ${key}` }));
    const tripUrl = `${origin}/trips/${trip}`;
    const uploadPath = `/media/${trip}`;
    const upload = {
      headers: {
        Origin: origin,
        "X-PaceNotes-Item": lastStopId,
        "X-PaceNotes-File": "private.pdf",
        "Content-Type": "application/octet-stream",
      },
      data: Buffer.from("Test ticket"),
    };
    expect((await http.post(uploadPath, upload)).status()).toBe(401);
    expect(
      (
        await request.post(origin + uploadPath, {
          ...upload,
          headers: { ...upload.headers, Origin: "https://unrelated.invalid" },
        })
      ).status(),
    ).toBe(403);
    expect((await request.post(origin + uploadPath, upload)).status()).toBe(204);
    await page.route("https://maps.googleapis.com/**", (route) => route.abort());
    await page.setViewportSize({ width: 1680, height: 1568 });
    const disconnect = Promise.withResolvers<() => Promise<void>>();
    const resume = Promise.withResolvers<void>();
    let interrupted = false;
    await page.routeWebSocket("**/sync", async (socket) => {
      if (interrupted) await resume.promise;
      const server = socket.connectToServer();
      disconnect.resolve(async () => {
        interrupted = true;
        await socket.close({ code: 4401, reason: "Web session ended" });
        await server.close();
      });
    });
    await page.goto(tripUrl);
    const join = page.getByRole("dialog", { name: "Who are you on this trip?" });
    await join.getByRole("textbox", { name: "New tripmate" }).fill("Private member record");
    await join.getByRole("button", { name: "Create tripmate" }).click();
    await expect(join).toHaveCount(0);
    for (const day of ["01", "03", "05", "07"]) {
      await expect(
        page.getByRole("button", { name: `Itinerary day ${day}`, exact: true }),
      ).toBeInViewport();
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.locator('[data-day-id="2027-05-14"]').scrollIntoViewIfNeeded();
    const privateFile = page.getByRole("link", { name: "private.pdf" });
    await expect(privateFile).toBeVisible();
    const filePath = await privateFile.getAttribute("href");
    if (!filePath) throw new Error("Missing file link");
    expect((await request.get(origin + filePath)).status()).toBe(200);
    await expect(
      page.getByRole("button", { name: "Itinerary day 14", exact: true }),
    ).toBeInViewport();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    const readOffline = async (available: boolean) => {
      const reader = await page.context().newPage();
      await page.context().setOffline(true);
      try {
        await reader.goto(tripUrl);
        if (available) {
          await reader.getByRole("button", { name: "Itinerary day 03", exact: true }).click();
          await expect(reader.getByText(/PRIVATE-42/)).toBeVisible();
          await expect(reader.getByText("private.pdf")).toHaveCount(0);
          await expect(reader.getByRole("textbox", { name: "Trip title" })).toHaveCount(0);
        } else {
          await expect(reader.getByText("This trip is not saved on this device.")).toBeVisible();
          await expect(reader.getByText("Shared test itinerary")).toHaveCount(0);
        }
      } finally {
        await reader.close();
        await page.context().setOffline(false);
      }
    };
    // WebSessions also closes with 4401 on a failed session query. Keep the
    // real socket disconnected so resync cannot repopulate an erased copy.
    const status = page.locator(".planner-header").getByRole("status");
    await (await disconnect.promise)();
    try {
      await expect(status).toContainText("Read-only");
      await readOffline(true);
    } finally {
      resume.resolve();
    }
    await expect(status).toContainText("Connected");
    // No browser history or shared storage in this second sign-in.
    const browser = page.context().browser();
    if (!browser) throw new Error("Browser required");
    const otherDevice = await browser.newPage();
    await otherDevice.route("https://maps.googleapis.com/**", (route) => route.abort());
    await otherDevice.goto(`${origin}/auth/login?returnTo=%2F`);
    const otherHistory = otherDevice.getByRole("region", { name: "Recent trips" });
    await expect(otherHistory.getByRole("link")).toHaveText(/Shared test itinerary/);
    await expect(otherHistory.getByRole("link")).toHaveAttribute("href", tripUrl);

    const local = await (
      await rpc(key, "trip.create", {
        idempotencyKey: randomUUID(),
        title: "Local trip",
        startDate: "2027-04-01",
        endDate: "2027-04-03",
        destination: { placeId: "test-place" },
        timeZone: "UTC",
      })
    ).json();
    const localId: string = local.result.id;
    await page.evaluate(
      (ids) => {
        localStorage.setItem(
          "pacenotes-recent-trips",
          JSON.stringify(
            ids.map((id, index) => ({
              id,
              title: index ? "Old title" : "Local trip",
              href: `${location.origin}/trips/${id}`,
              openedAt: "2020-02-02T00:00:00Z",
            })),
          ),
        );
      },
      [localId, trip],
    );
    const home = await page.context().newPage();
    await home.route(
      (url) => url.origin !== origin,
      (route) => route.abort(),
    );
    await home.goto(`${origin}/`);
    const recent = home.getByRole("heading", { name: "Recent trips" });
    const create = home.getByRole("button", { name: "Create trip", exact: true });
    await expect(recent).toBeVisible();
    await expect(create).toBeVisible();
    const history = home.getByRole("region", { name: "Recent trips" });
    await expect(history.getByRole("link")).toHaveText([/Shared test itinerary/, /Local trip/]);
    await history.getByRole("button", { name: "Forget" }).first().click();
    await expect(history.getByRole("link")).toHaveText([/Local trip/]);
    await home.reload();
    await expect(history.getByRole("link")).toHaveText([/Local trip/]);
    await otherDevice.reload();
    await expect(otherHistory.getByText("No recent trips.")).toBeVisible();
    await otherDevice.close();
    await page.bringToFront();
    await page.getByRole("button", { name: "Account", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "API keys", exact: true })).toBeVisible();
    await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
    await expect(page.getByRole("link", { name: "Sign in", exact: true }).first()).toBeVisible();
    await home.bringToFront();
    // Headless Chromium can keep both tabs focused.
    await home.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(home.getByRole("link", { name: "Sign in", exact: true }).first()).toBeVisible();
    await expect(recent).toHaveCount(0);
    await expect(create).toHaveCount(0);
    await home.close();
    await readOffline(false);
    await page.goto(`${origin}/`);
    const navSignIn = page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Sign in" });
    await expect(navSignIn).toBeVisible();
    await expect(navSignIn).toHaveAttribute("href", "/auth/login?returnTo=%2F");
    await expect(page.getByRole("main").getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Build the day. Keep the map moving." }),
    ).toBeVisible();
    const features = page.getByRole("region", { name: "Features" });
    await expect(features.getByRole("heading")).toHaveText([
      "Map and list together",
      "Edit together",
      "Plan the whole day",
      "Stay fast at scale",
    ]);
    await expect(page.getByRole("heading", { name: "Recent trips" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create trip" })).toHaveCount(0);

    const readOptions = async () =>
      (await (await rpc(key, "trip.read", { select: { kind: "alternatives" } }, trip)).json())
        .result;
    let options = await readOptions();
    for (const change of [
      {
        kind: "create",
        id: "final-day",
        name: "Final day",
        dayId: "2027-05-14",
        optionId: "tour",
        optionName: "Tour",
        itemIds: [lastStopId],
      },
      {
        kind: "addOption",
        choiceId: "final-day",
        optionId: "late",
        name: "Later tour",
        copyFromId: "tour",
      },
      {
        kind: "addOption",
        choiceId: "final-day",
        optionId: "rest",
        name: "Rest",
        note: "Meet back at the hotel.",
      },
    ]) {
      const updated = await (
        await rpc(key, "alternatives.update", { expected: options.version, change }, trip)
      ).json();
      expect(updated.error).toBeUndefined();
      options = updated.result;
    }
    await page.goto(
      `${origin}/auth/login?returnTo=${encodeURIComponent(new URL(tripUrl).pathname)}`,
    );
    await expect(page).toHaveURL(tripUrl);
    const openSettings = page.getByRole("button", { name: "Trip settings", exact: true });
    const settings = page.getByRole("dialog", { name: "Trip settings" });
    const save = settings.getByRole("button", { name: "Save settings" });
    const openShare = page.getByRole("button", { name: "Share", exact: true });
    const shareDialog = page.getByRole("dialog", { name: "Share", exact: true });
    const visible = shareDialog.getByRole("checkbox", { name: "Public itinerary", exact: true });
    const copyLink = shareDialog.getByRole("button", { name: "Copy link" });
    await openSettings.click();
    await expect(settings.getByRole("checkbox", { name: "Public itinerary" })).toHaveCount(0);
    const end = settings.getByLabel("End", { exact: true });
    await end.fill("2027-05-13");
    const impact = settings.getByRole("status").filter({ hasText: "Affected options" });
    // Both options lose their placement, but they share a single inbox item.
    await expect(impact).toContainText("Days removed: 1. Items moving to Places to visit: 1.");
    await expect(impact).toContainText("Final day: Tour");
    await expect(impact).toContainText("Final day: Later tour");
    await end.fill("2027-05-14");
    await expect(impact).toHaveCount(0);
    await settings.getByLabel("Trip time zone").fill("Europe/Paris");
    await save.click();
    await expect(settings).toHaveCount(0);
    await openShare.click();
    await expect(visible).toBeEnabled();
    await expect(visible).not.toBeChecked();
    await expect(visible).toHaveAccessibleDescription(/without signing in/);
    const help = shareDialog.getByRole("button", {
      name: "What is visible in a public itinerary?",
    });
    const tooltip = page.getByRole("tooltip").filter({ hasText: "without signing in" });
    await expect(tooltip).toBeHidden();
    await help.hover();
    await expect(tooltip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tooltip).toBeHidden();
    await expect(shareDialog).toBeVisible();
    await expect(visible).not.toBeChecked();
    const guest = await browser.newContext();
    try {
      await guest.route("https://maps.googleapis.com/**", (route) => route.abort());
      const visitor = await guest.newPage();
      const syncRequests: string[] = [];
      visitor.on("websocket", (socket) => {
        const { pathname } = new URL(socket.url());
        if (pathname === "/sync") syncRequests.push(pathname);
      });
      await visitor.goto(`${tripUrl}?view=expenses`);
      await expect(
        visitor.getByRole("link", { name: "Sign in", exact: true }).first(),
      ).toBeVisible();
      const privateMessage = visitor.getByText("Sign in to open this trip.", { exact: true });
      const itinerary = visitor.getByText("Shared test itinerary", { exact: true });
      await expect(privateMessage).toBeVisible();
      const previewHtml = async () => (await http.get(tripUrl)).text();
      expect(await previewHtml()).not.toContain("Shared test itinerary");
      await visible.check();
      await expect(itinerary.first()).toBeVisible({ timeout: 10_000 });
      await copyLink.click();
      await expect(shareDialog).toHaveCount(0);
      await expect(visitor.getByText("Private member record")).toHaveCount(0);
      expect((await visitor.content()).includes("Private member record")).toBe(false);
      expect((await visitor.content()).includes("private.pdf")).toBe(false);
      expect((await http.get(filePath)).status()).toBe(401);
      expect(
        (await http.get(filePath, { headers: { Authorization: `Bearer ${key}` } })).status(),
      ).toBe(401);
      expect((await http.get("/mcp")).status()).toBe(401);

      const header = visitor.locator(".planner-header");
      await expect(header.getByRole("button", { name: "Expenses" })).toHaveCount(0);
      await expect(header.getByRole("button", { name: "Trip settings" })).toHaveCount(0);
      await expect(header.getByRole("textbox")).toHaveCount(0);
      await expect(visitor.locator(".map-panel")).toHaveCount(0);
      await openMap(visitor);
      await expect(visitor.locator(".map-panel")).toBeVisible();
      await expect(
        visitor.locator(
          ".entry-select[aria-keyshortcuts], [data-rfd-draggable-id], [data-place-trigger], .leg-mode, .status-pill",
        ),
      ).toHaveCount(0);
      const booking = visitor
        .locator(".itinerary-entry")
        .getByRole("button", { name: "Itinerary day 03", exact: true });
      await booking.click();
      await expect(visitor.locator(".markdown-preview strong")).toHaveText("east entrance");
      await expect(visitor.locator(".item-editor")).toHaveCount(0);
      await booking.click();
      await expect(visitor.locator(".markdown-preview")).toHaveCount(0);
      await header.getByRole("button", { name: "Calendar", exact: true }).click();
      const calendar = visitor.getByRole("region", { name: "Trip calendar" });
      await expect(calendar).toBeVisible();
      await expect(calendar.locator('[draggable="true"]')).toHaveCount(0);
      await expect(
        calendar.getByRole("button", { name: /^Add (lodging|calendar item)/ }),
      ).toHaveCount(0);
      const block = calendar
        .locator("[data-calendar-item-id]")
        .filter({ hasText: "Itinerary day 03" });
      await expect(block.getByRole("button")).toHaveCount(1);
      await block.getByRole("button").click();
      await expect(calendar.locator("[data-calendar-details] strong")).toHaveText("east entrance");
      await expect(calendar.getByRole("textbox")).toHaveCount(0);
      await expect(visitor.locator("body")).not.toContainText("PRIVATE-42");
      await expect(visitor.locator("body")).not.toContainText("Private booking");
      await header.getByRole("button", { name: "Itinerary", exact: true }).click();

      const lastStop = visitor.getByText("Itinerary day 14", { exact: true });
      await expect(lastStop).toBeVisible();
      await visitor.getByRole("button", { name: "Final day: Tour", exact: true }).click();
      await visitor.getByRole("menuitem", { name: "Rest", exact: true }).click();
      await expect(visitor.getByText("Meet back at the hotel.")).toBeVisible();
      await expect(lastStop).toHaveCount(0);
      const rest = visitor.getByRole("button", { name: "Final day: Rest", exact: true });
      await expect(rest).toBeVisible();
      await expect(visitor.getByRole("button", { name: "Select for trip" })).toHaveCount(0);
      await visitor.getByRole("button", { name: "Alternatives", exact: true }).click();
      const list = visitor.getByRole("dialog", { name: "Alternatives" });
      await expect(list).toBeVisible();
      await expect(list.getByRole("button", { name: "Add alternative" })).toHaveCount(0);
      await list.getByRole("button", { name: "Compare routes" }).click();
      const compare = visitor.getByRole("dialog", { name: "Compare routes" });
      await expect(compare.getByText("Meet back at the hotel.")).toBeVisible();
      await expect(compare.getByText("Itinerary day 14", { exact: true })).toHaveCount(2);
      await expect(compare.getByRole("button", { name: "Select for trip" })).toHaveCount(0);
      await expect(compare.getByRole("button", { name: "Show route 1 on the map" })).toBeDisabled();
      // A tab switch revokes the displayed projection until the permission check succeeds.
      await visitor.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await expect(compare).toHaveCount(0);
      await expect(rest).toBeVisible();
      const shared = await readOptions();
      expect(shared.choices[0].selectedId).toBe("tour");

      const selection = await (
        await rpc(
          key,
          "alternatives.update",
          { expected: shared.version, change: { kind: "select", optionId: "late" } },
          trip,
        )
      ).json();
      expect(selection.error).toBeUndefined();
      const follow = visitor.getByRole("button", { name: "Show route", exact: true });
      await expect(follow).toBeVisible();
      await expect(rest).toBeVisible();
      await follow.click();
      await expect(visitor.getByRole("button", { name: "Final day: Later tour" })).toBeVisible();
      await expect(lastStop).toBeVisible();
      await openSettings.click();
      await expect(settings.getByLabel("Trip time zone")).toHaveValue("Europe/Paris");
      await settings.getByRole("button", { name: "Cancel" }).click();
      await openShare.click();
      await expect(visible).toBeChecked();
      const response = await visitor.reload();
      const html = await response?.text();
      expect(html).toContain('property="og:title" content="Shared test itinerary"');
      expect(html).not.toContain("Private member record");
      expect(html).not.toContain("Meet back at the hotel.");
      const image = await visitor.locator('meta[property="og:image"]').getAttribute("content");
      if (!image?.startsWith(`${origin}/og/`)) throw new Error("Missing public image");
      expect((await http.get(image)).headers()["content-type"]).toBe("image/png");
      await expect(itinerary.first()).toBeVisible();
      await expect(lastStop).toBeVisible();
      await visible.uncheck();
      await expect(itinerary).toHaveCount(0, { timeout: 20_000 });
      await shareDialog.getByRole("button", { name: "Close dialog" }).click();
      await expect(privateMessage).toBeVisible();
      await expect(
        visitor.getByRole("link", { name: "Sign in", exact: true }).first(),
      ).toBeVisible();
      expect(await previewHtml()).not.toContain("Shared test itinerary");
      expect((await http.get(image)).status()).toBe(404);
      expect((await page.request.get(image)).status()).toBe(404);
      // No edit changed the document revision while this itinerary was private.
      await openShare.click();
      await expect(visible).toBeEnabled();
      await expect(visible).not.toBeChecked();
      await visible.check();
      await copyLink.click();
      await expect(shareDialog).toHaveCount(0);
      await expect(itinerary.first()).toBeVisible({ timeout: 10_000 });
      await expect(visitor.getByText("Private member record")).toHaveCount(0);
      expect((await http.get(image)).status()).toBe(404);
      await visitor.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      await guest.setOffline(true);
      await visitor.goto(tripUrl);
      await expect(visitor.getByText("This trip is not saved on this device.")).toBeVisible();
      await expect(itinerary).toHaveCount(0);
      expect(syncRequests).toEqual([]);
    } finally {
      await guest.close();
    }

    // The browser still requests English. Native account pages must use the saved UI language.
    await openSettings.click();
    await settings.getByRole("combobox", { name: "UI language: English" }).click();
    await page.getByRole("option", { name: "简体中文" }).click();
    await save.click();
    await page.getByRole("button", { name: "账户", exact: true }).click();
    await page.getByRole("menuitem", { name: "API 密钥" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    const grants = page.getByRole("region", { name: "API 密钥和已连接的应用" });
    await expect(grants.getByRole("button", { name: "撤销 Test client" })).toBeEnabled();
    await page.getByRole("textbox", { name: "密钥名称" }).fill("Temporary");
    await page.getByRole("button", { name: "创建 API 密钥" }).click();
    await expect(page.getByText("请立即复制你的 API 密钥。密钥不会再次显示。")).toBeVisible();
    await grants.getByRole("button", { name: "撤销 Temporary" }).click();
    await expect(grants.getByText("Temporary")).toHaveCount(0);
    await expect(grants.getByRole("button", { name: `撤销 ${form.name}` })).toBeEnabled();

    expect(
      (
        await http.get("/auth/account", {
          headers: { Authorization: `Bearer ${key}` },
          maxRedirects: 0,
        })
      ).status(),
    ).not.toBe(200);
    const ws = new WebSocket(`${origin.replace(/^http/, "ws")}/api/v1/ws`, {
      headers: { Authorization: `Bearer ${fresh.access_token}`, "X-PaceNotes-Trip-Id": trip },
    });
    const connected = Promise.withResolvers<void>();
    const closed = Promise.withResolvers<void>();
    ws.once("open", connected.resolve);
    ws.once("error", connected.reject);
    ws.once("close", () => closed.resolve());
    try {
      await connected.promise;
      const sse = await fetch(`${origin}/api/v1/events`, {
        headers: { Authorization: `Bearer ${fresh.access_token}`, "X-PaceNotes-Trip-Id": trip },
        signal: AbortSignal.timeout(30_000),
      });
      expect(sse.status).toBe(200);
      const endOfEvents = sse.text();
      const mcpVersion = "2025-11-25";
      const mcpPath = "/mcp";
      const mcpRead = (credential?: string) => {
        const version = "2026-07-28";
        const name = "trip.read";
        const method = "tools/call";
        return (credential ? http : page.request).post(origin + mcpPath, {
          headers: {
            ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
            Accept: "application/json, text/event-stream",
            "Mcp-Protocol-Version": version,
            "Mcp-Method": method,
            "Mcp-Name": name,
          },
          data: {
            jsonrpc: "2.0",
            id: 1,
            method,
            params: {
              _meta: {
                "io.modelcontextprotocol/protocolVersion": version,
                "io.modelcontextprotocol/clientCapabilities": {},
              },
              name,
              arguments: { tripId: trip, select: { kind: "snapshot" } },
            },
          },
        });
      };
      // A signed-in browser session is not an MCP credential.
      expect((await mcpRead()).status()).toBe(401);
      const mcpSnapshot = await (await mcpRead(fresh.access_token)).json();
      expect(mcpSnapshot.result.structuredContent.snapshot.id === trip).toBe(true);
      const headers = {
        Authorization: `Bearer ${fresh.access_token}`,
        Accept: "application/json, text/event-stream",
        "Mcp-Protocol-Version": mcpVersion,
      };
      const init = await http.post(mcpPath, {
        headers,
        data: {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: mcpVersion },
        },
      });
      const sessionId = init.headers()["mcp-session-id"];
      if (!sessionId) throw new Error("Missing MCP session");
      const wrongClient = await http.post(mcpPath, {
        headers: { ...headers, Authorization: `Bearer ${key}`, "Mcp-Session-Id": sessionId },
        data: { jsonrpc: "2.0", id: 2, method: "tools/list" },
      });
      expect(wrongClient.status()).toBe(404);
      const subscription = await http.post(mcpPath, {
        headers: { ...headers, "Mcp-Session-Id": sessionId },
        data: {
          jsonrpc: "2.0",
          id: 3,
          method: "resources/subscribe",
          params: { uri: `pacenotes://trip/${trip}/changes` },
        },
      });
      expect(await subscription.json()).toMatchObject({ id: 3, result: {} });
      const notices = await fetch(origin + mcpPath, {
        headers: { ...headers, "Mcp-Session-Id": sessionId },
        signal: AbortSignal.timeout(30_000),
      });
      expect(notices.status).toBe(200);
      const endOfMcp = notices.text();
      // Reuse of the spent refresh token revokes this grant, not the independent API key.
      expect((await http.post(metadata.token_endpoint, { form: renew })).status()).toBe(400);
      await Promise.all([closed.promise, endOfEvents, endOfMcp]);
      expect((await mcpRead(fresh.access_token)).status()).toBe(401);
      const keySnapshot = await (await mcpRead(key)).json();
      expect(keySnapshot.result.structuredContent.snapshot.id === trip).toBe(true);
      expect(
        (
          await rpc(fresh.access_token, "trip.read", { select: { kind: "snapshot" } }, trip)
        ).status(),
      ).toBe(401);
      expect((await rpc(key, "trip.read", { select: { kind: "snapshot" } }, trip)).status()).toBe(
        200,
      );
    } finally {
      ws.terminate();
    }
    const Cookie = (await page.context().cookies(origin))
      .map(({ name, value }) => `${name}=${value}`)
      .join("; ");
    const live = new WebSocket(`${origin.replace(/^http/, "ws")}/sync`, {
      origin,
      headers: { Cookie },
    });
    try {
      const revoked = new Promise<number>((resolve) => live.once("close", resolve));
      await new Promise<void>((resolve, reject) =>
        live.once("open", resolve).once("error", reject),
      );
      issuer.deny();
      await page.goto(`${origin}/auth/login?returnTo=/auth/account`);
      expect(await revoked).toBe(4401);
      expect([401, 403]).toContain(await syncHandshake({ Cookie }));
      expect((await rpc(key, "trip.read", { select: { kind: "snapshot" } }, trip)).status()).toBe(
        401,
      );
    } finally {
      live.terminate();
    }
  } finally {
    await http.dispose();
    app.kill("SIGKILL");
    await exited.promise;
    await issuer.close();
    await receiver[Symbol.asyncDispose]();
  }
});
