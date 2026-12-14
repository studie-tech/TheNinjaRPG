import { afterEach, describe, expect, it } from "bun:test";
import { GET, OPTIONS } from "@/app/.well-known/oauth-protected-resource/route";

const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

afterEach(() => {
  if (publishableKey === undefined) {
    delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  } else {
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = publishableKey;
  }
});

describe("MCP OAuth discovery", () => {
  it("advertises game scopes so clients request write access without unrelated provider scopes", async () => {
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = `pk_test_${Buffer.from(
      "tnr-test.clerk.accounts.dev$",
    ).toString("base64")}`;

    const response = GET(
      new Request("https://game.example/.well-known/oauth-protected-resource"),
    );
    expect(response.status).toBe(200);
    const metadata = await response.json();
    expect(metadata.resource).toBe("https://game.example");
    expect(metadata.authorization_servers).toEqual([
      "https://tnr-test.clerk.accounts.dev",
    ]);
    expect(metadata.scopes_supported).toEqual([
      "profile",
      "email",
      "offline_access",
      "write",
    ]);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("allows discovery preflights without authentication", () => {
    const response = OPTIONS();
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });
});
