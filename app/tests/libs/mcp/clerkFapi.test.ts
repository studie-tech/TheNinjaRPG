import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { getClerkFrontendApiUrl, isAllowedClerkFapiHost } from "@/libs/mcp/clerkFapi";

/** A publishable key whose encoded FAPI host is `host`, as Clerk builds them. */
const keyFor = (host: string, environment = "live") =>
  `pk_${environment}_${Buffer.from(`${host}$`).toString("base64")}`;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getClerkFrontendApiUrl", () => {
  it("accepts our production custom domain", () => {
    expect(getClerkFrontendApiUrl(keyFor("clerk.theninja-rpg.com"))).toBe(
      "https://clerk.theninja-rpg.com",
    );
  });

  it("still accepts Clerk-hosted development and production domains", () => {
    expect(getClerkFrontendApiUrl(keyFor("tnr-test.clerk.accounts.dev", "test"))).toBe(
      "https://tnr-test.clerk.accounts.dev",
    );
    expect(getClerkFrontendApiUrl(keyFor("tnr-app.clerk.com"))).toBe(
      "https://tnr-app.clerk.com",
    );
    expect(getClerkFrontendApiUrl(keyFor("clerk.tnr.lcl.dev", "test"))).toBe(
      "https://clerk.tnr.lcl.dev",
    );
  });

  it("rejects a random host", () => {
    expect(getClerkFrontendApiUrl(keyFor("clerk.evil.com"))).toBeNull();
    expect(getClerkFrontendApiUrl(keyFor("attacker.example"))).toBeNull();
  });

  it("rejects hosts that only resemble our custom domain", () => {
    for (const host of [
      "clerk.theninja-rpg.com.evil.com",
      "evil.clerk.theninja-rpg.com",
      "xclerk.theninja-rpg.com",
      "clerk.theninja-rpg.co",
      "CLERK.THENINJA-RPG.COM",
      "clerk.theninja-rpg.com/path",
      "clerk.theninja-rpg.com:8443",
    ]) {
      expect(getClerkFrontendApiUrl(keyFor(host))).toBeNull();
    }
  });

  it("rejects missing, malformed and oversized keys", () => {
    expect(getClerkFrontendApiUrl(undefined)).toBeNull();
    expect(getClerkFrontendApiUrl("")).toBeNull();
    expect(getClerkFrontendApiUrl("pk_live")).toBeNull();
    expect(getClerkFrontendApiUrl(keyFor(`${"a".repeat(300)}.clerk.com`))).toBeNull();
  });
});

describe("isAllowedClerkFapiHost", () => {
  it("allows only the listed custom domain outside Clerk's own domains", () => {
    expect(isAllowedClerkFapiHost("clerk.theninja-rpg.com")).toBe(true);
    expect(isAllowedClerkFapiHost("theninja-rpg.com")).toBe(false);
    expect(isAllowedClerkFapiHost("www.theninja-rpg.com")).toBe(false);
    expect(isAllowedClerkFapiHost("a..clerk.com")).toBe(false);
  });
});
