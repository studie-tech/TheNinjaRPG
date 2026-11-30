import { afterEach, describe, expect, it, vi } from "bun:test";
import dns from "node:dns";
import { isPrivateIp, validateUrlForSsrf } from "@/server/utils/ssrf";

afterEach(() => vi.restoreAllMocks());

/** Answers each lookup with the next address list, like a rotating CDN resolver. */
const mockLookups = (...answers: string[][]) => {
  const lookup = vi.spyOn(dns.promises, "lookup");
  for (const answer of answers) {
    lookup.mockImplementationOnce((async () =>
      answer.map((address) => ({ address, family: 4 }))) as never);
  }
  return lookup;
};

describe("isPrivateIp", () => {
  it.each([
    "64:ff9b::a9fe:a9fe",
    "64:ff9b:1:1234::c0a8:101",
    "2002:c0a8:0101::1",
    "2002:7f00:0001::1",
    "2001:0000:4136:e378:8000:63bf:3fff:fdd2",
    "2001:0:4136:e378:8000:63bf:3fff:fdd2",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "0:0:0:0:0:ffff:7f00:1",
    "::127.0.0.1",
    "::192.168.1.1",
  ])("blocks IPv6 transition address %s", (ip) => {
    expect(isPrivateIp(ip)).toBe(true);
  });

  it.each(["fe80::1", "febf::1", "fc00::1", "fdff::1", "ff02::1"])(
    "blocks non-public IPv6 address %s",
    (ip) => {
      expect(isPrivateIp(ip)).toBe(true);
    },
  );

  it("allows a public unicast IPv6 address", () => {
    expect(isPrivateIp("2606:4700:4700::1111")).toBe(false);
  });

  it.each([
    "http://[64:ff9b::a9fe:a9fe]/latest/meta-data/",
    "http://[2002:c0a8:0101::1]/",
    "http://[::ffff:127.0.0.1]/",
  ])("rejects transition address URL %s", async (url) => {
    expect(await validateUrlForSsrf(url)).toBe(false);
  });
});

describe("validateUrlForSsrf DNS checks", () => {
  it("accepts a CDN host whose address order rotates between lookups", async () => {
    // discord.gg answers 162.159.x.234 in a different order on every query.
    const lookup = mockLookups(
      ["162.159.135.234", "162.159.136.234"],
      ["162.159.136.234", "162.159.135.234"],
    );

    expect(await validateUrlForSsrf("https://discord.gg/abcdef")).toBe(true);
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(lookup).toHaveBeenCalledWith("discord.gg", { all: true });
  });

  it("rejects a host with any private address in either lookup", async () => {
    mockLookups(["162.159.135.234"], ["162.159.135.234", "127.0.0.1"]);

    expect(await validateUrlForSsrf("https://rebind.example/")).toBe(false);
  });

  it("rejects a host that resolves to no address", async () => {
    mockLookups([], []);

    expect(await validateUrlForSsrf("https://empty.example/")).toBe(false);
  });
});
