import { describe, expect, it } from "bun:test";
import {
  extractContentUrls,
  LINK_CLEANER_LIMITS,
  planLinkProbes,
} from "@/libs/linkCleaner";

const limits = { perItem: 3, perUser: 4, perHost: 5, perRun: 6 };

const links = (host: string, count: number, prefix = "p") =>
  Array.from({ length: count }, (_, i) => `https://${host}/${prefix}${i}`).join(" ");

describe("extractContentUrls", () => {
  it("lists each http(s) link once, in order", () => {
    const content =
      'see https://a.example/x and <img src="http://b.example/y.png"> https://a.example/x';
    expect(extractContentUrls(content)).toEqual([
      "https://a.example/x",
      "http://b.example/y.png",
    ]);
  });
});

describe("planLinkProbes", () => {
  it("probes at most perItem links from one item", () => {
    const planned = planLinkProbes(
      [{ id: "1", userId: "u", content: links("a.example", 10) }],
      limits,
    );
    expect([...planned]).toEqual([
      "https://a.example/p0",
      "https://a.example/p1",
      "https://a.example/p2",
    ]);
  });

  it("probes at most perUser links for one author across items", () => {
    const items = ["a", "b", "c"].map((host, i) => ({
      id: `${i}`,
      userId: "u",
      content: links(`${host}.example`, 3),
    }));
    expect(planLinkProbes(items, limits).size).toBe(4);
  });

  it("probes at most perHost links on one host across authors", () => {
    const items = ["u1", "u2", "u3"].map((userId) => ({
      id: userId,
      userId,
      content: links("victim.example", 3, userId),
    }));
    const planned = planLinkProbes(items, limits);
    expect(planned.size).toBe(5);
    expect([...planned].every((url) => url.startsWith("https://victim.example/"))).toBe(
      true,
    );
  });

  it("stops at perRun links", () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      id: `${i}`,
      userId: `u${i}`,
      content: links(`h${i}.example`, 3),
    }));
    expect(planLinkProbes(items, limits).size).toBe(6);
  });

  it("probes a link shared by several items once and charges it once", () => {
    const shared = "https://shared.example/a";
    const items = [
      { id: "1", userId: "u", content: shared },
      { id: "2", userId: "u", content: `${shared} ${links("b.example", 3)}` },
    ];
    const planned = planLinkProbes(items, limits);
    expect(planned.has(shared)).toBe(true);
    expect(planned.size).toBe(3);
  });

  it("bounds a flood of links in default limits", () => {
    const items = Array.from({ length: 500 }, (_, i) => ({
      id: `${i}`,
      userId: "flooder",
      content: links(`h${i}.example`, 50),
    }));
    expect(planLinkProbes(items).size).toBe(LINK_CLEANER_LIMITS.perUser);
  });
});
