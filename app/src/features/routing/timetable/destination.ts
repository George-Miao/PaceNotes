import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

// Exclude special-use networks as well as private LANs. Only accept native
// global IPv6 unicast, never embedded IPv4, transition or scoped addresses.
const special = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  special.addSubnet(network, bits);
special.addAddress("168.63.129.16"); // Azure virtual platform address
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
special.addSubnet("2001::", 23, "ipv6");
special.addSubnet("2001:db8::", 32, "ipv6");
special.addSubnet("2002::", 16, "ipv6");
special.addSubnet("3fff::", 20, "ipv6");

export class InvalidDestination extends Error {
  constructor() {
    super("Non-public timetable destination");
  }
}

export async function destination(url: URL) {
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) {
    throw new InvalidDestination();
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const address = isIP(host) ? host : (await lookup(host, { order: "ipv4first" })).address;
  const family = isIP(address);
  if (family === 4 && !special.check(address)) return address;
  if (
    family === 6 &&
    !address.includes("%") &&
    globalV6.check(address, "ipv6") &&
    !special.check(address, "ipv6")
  )
    return address;
  throw new InvalidDestination();
}
