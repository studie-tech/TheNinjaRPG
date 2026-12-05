import { describe, expect, it } from "bun:test";
import { isRetryableTrpcError } from "@/utils/error";

describe("tRPC response transport errors", () => {
  it("recognizes a truncated response even with a minified browser stack", () => {
    const cause = new SyntaxError("Unexpected end of JSON input");
    cause.stack = `${cause.message}\n at r (https://www.theninja-rpg.com/_next/static/chunks/client.js:1:20)`;
    expect(
      isRetryableTrpcError({
        message: cause.message,
        cause,
        meta: { response: new Response("", { status: 200 }) },
      }),
    ).toBe(true);
    // An application parse failure without a response remains reportable.
    expect(isRetryableTrpcError({ message: cause.message, cause })).toBe(false);
  });

  it("preserves structured server errors and unrelated failures", () => {
    expect(
      isRetryableTrpcError({
        message: "Server failed",
        data: { code: "INTERNAL_SERVER_ERROR" },
        meta: { response: new Response("", { status: 503 }) },
      }),
    ).toBe(false);
    expect(isRetryableTrpcError({ message: "Unknown error" })).toBe(false);
    expect(
      isRetryableTrpcError({
        message: "Unknown error",
        meta: { response: new Response("null", { status: 400 }) },
      }),
    ).toBe(false);
  });
});
