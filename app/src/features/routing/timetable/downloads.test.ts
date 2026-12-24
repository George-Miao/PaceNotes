import { EventEmitter } from "node:events";
import type { RequestOptions } from "node:http";
import { beforeEach, expect, it, vi } from "vitest";
import { InvalidDestination } from "./destination";
import { getPublic } from "./downloads";

const { lookup, send } = vi.hoisted(() => ({ lookup: vi.fn(), send: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup }));
vi.mock("node:https", () => ({ get: send }));
vi.mock("node:http", () => ({ get: send }));

beforeEach(() => {
  lookup.mockReset();
  send.mockReset();
});

it.each([
  "http://127.0.0.1/",
  "http://[::1]/",
  "http://169.254.169.254/",
  "https://100.64.0.1/",
  "https://192.168.1.1/",
  "https://[::ffff:10.1.2.3]/",
  "https://[fe80::1]/",
  "https://[fd01::1]/",
  "https://[2001:db8::1]/",
  "https://[64:ff9b::1]/",
  "https://0.0.0.0/",
])("rejects non-public destination %s before connecting", async (url) => {
  await expect(getPublic(url)).rejects.toBeInstanceOf(InvalidDestination);
  expect(send).not.toHaveBeenCalled();
});

it.each(["/revised.zip", "https://cdn.example.org/latest.zip"])(
  "pins the socket and checks DNS again for redirect %s",
  async (location) => {
    lookup
      .mockResolvedValueOnce({ address: "1.1.1.1" })
      .mockResolvedValueOnce({ address: "172.16.1.2" });
    const connected: string[] = [];
    send.mockImplementation((url: URL, options: RequestOptions, respond) => {
      options.lookup?.(url.hostname, {}, (_error, ip) => connected.push(String(ip)));
      respond({ statusCode: 302, headers: { location }, destroy() {} });
      return new EventEmitter();
    });
    await expect(getPublic("https://publisher.example.org/schedule.zip")).rejects.toBeInstanceOf(
      InvalidDestination,
    );
    expect(connected).toEqual(["1.1.1.1"]);
    expect(send).toHaveBeenCalledTimes(1);
  },
);
