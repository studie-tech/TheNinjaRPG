import { describe, expect, it } from "bun:test";
import { TRPCClientError } from "@trpc/client";
import { isRetryableTrpcError } from "@/utils/error";

describe("tRPC response transport errors", () => {
  it.each([undefined, {}])(
    "recognizes a wrapped browser JSON rejection without response metadata: %j",
    (meta) => {
      const cause = new SyntaxError(
        "Failed to execute 'json' on 'Response': Unexpected end of JSON input",
      );
      cause.stack = `${cause.name}: ${cause.message}\n at httpRequest (http://localhost:3442/_next/static/chunks/node_modules_%40trpc_client_dist_x.js:680:28)\n at async Object.fetch (http://localhost:3442/_next/static/chunks/node_modules_%40trpc_client_dist_x.js:252:33)`;
      const error = TRPCClientError.from(cause, { meta });
      expect(error.data).toBeUndefined();
      expect(error.meta?.response).toBeUndefined();
      expect(isRetryableTrpcError(error)).toBe(true);
      expect(isRetryableTrpcError({ message: cause.message, cause })).toBe(false);
    },
  );

  it("recognizes a truncated response even with a minified browser stack", () => {
    const cause = new SyntaxError("Unexpected end of JSON input");
    cause.stack = `${cause.message}\n at r (https://www.theninja-rpg.com/_next/static/chunks/client.js:1:20)`;
    expect(
      isRetryableTrpcError(
        TRPCClientError.from(cause, {
          meta: { response: new Response("", { status: 200 }) },
        }),
      ),
    ).toBe(true);
    // An application parse failure without a response remains reportable.
    expect(isRetryableTrpcError({ message: cause.message, cause })).toBe(false);
  });

  it.each([
    "Unexpected end of JSON input",
    "JSON.parse: unexpected end of data at line 1 column 1 of the JSON data",
  ])("preserves a structured server parse failure: %s", (message) => {
    const error = TRPCClientError.from(
      {
        error: {
          message,
          code: -32603,
          data: { code: "INTERNAL_SERVER_ERROR" },
        },
      },
      { meta: { response: new Response("", { status: 500 }) } },
    );
    expect(error.cause).toBeUndefined();
    expect(error.data?.code).toBe("INTERNAL_SERVER_ERROR");
    expect(isRetryableTrpcError(error)).toBe(false);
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
