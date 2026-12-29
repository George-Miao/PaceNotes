import { Buffer } from "node:buffer";
import type { Page } from "@playwright/test";

export async function serveTiles(page: Page, browserKey: string) {
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const pen = canvas.getContext("2d");
    if (!pen) throw new Error("Canvas unavailable");
    pen.fillStyle = "#e4eedc";
    pen.fillRect(0, 0, 256, 256);
    pen.strokeStyle = "white";
    pen.lineWidth = 8;
    pen.moveTo(0, 64);
    pen.lineTo(256, 192);
    pen.moveTo(64, 256);
    pen.lineTo(192, 0);
    pen.stroke();
    return canvas.toDataURL().slice("data:image/png;base64,".length);
  });
  const body = Buffer.from(image, "base64");
  const provider = { denied: false, sessions: 0 };
  await page.route("https://tile.googleapis.com/**", async (route) => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (searchParams.get("key") !== browserKey) return route.fulfill({ status: 403 });
    if (pathname === "/v1/createSession" && request.method() === "POST") {
      provider.sessions++;
      if (provider.denied) return route.fulfill({ status: 403 });
      return route.fulfill({
        json: {
          session: "sample-session",
          expiry: "4102444800",
          tileWidth: 256,
          tileHeight: 256,
          imageFormat: "png",
        },
      });
    }
    if (pathname === "/tile/v1/viewport") {
      return route.fulfill({ json: { copyright: "Example cartography" } });
    }
    if (/^\/v1\/2dtiles\/\d+\/\d+\/\d+$/.test(pathname)) {
      return route.fulfill({ contentType: "image/png", body });
    }
    return route.abort();
  });
  return provider;
}
