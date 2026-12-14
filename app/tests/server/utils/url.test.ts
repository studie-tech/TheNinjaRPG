import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import dns from "node:dns";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { publicAddressLookup } from "@/server/utils/ssrf";
import { isUrlAccessible } from "@/server/utils/url";

let answers: dns.LookupAddress[];
let response: PassThrough & { statusCode: number; headers: Record<string, string> };
let request: PassThrough & { end: () => void };

/** Answer connection lookups with `answers` and requests with `response`. */
const mockNetwork = (client: typeof http | typeof https) => {
  vi.spyOn(dns, "lookup").mockImplementation(((
    _host: string,
    _options: dns.LookupAllOptions,
    callback: (error: NodeJS.ErrnoException | null, a: dns.LookupAddress[]) => void,
  ) => {
    queueMicrotask(() => callback(null, answers));
  }) as never);
  return vi.spyOn(client, "request").mockImplementation(((
    url: URL,
    options: http.RequestOptions,
    onResponse: (response: IncomingMessage) => void,
  ) => {
    options.lookup?.(url.hostname, { all: true }, (error) => {
      if (error) return void request.emit("error", error);
      onResponse(response as unknown as IncomingMessage);
    });
    return request;
  }) as never);
};

beforeEach(() => {
  answers = [{ address: "93.184.216.34", family: 4 }];
  response = Object.assign(new PassThrough(), { statusCode: 200, headers: {} });
  request = Object.assign(new PassThrough(), { end: () => {} });
});
afterEach(() => vi.restoreAllMocks());

describe("isUrlAccessible", () => {
  it.each([200, 404, 503])(
    "treats an HTTP %s response as reachable",
    async (status) => {
      response.statusCode = status;
      const send = mockNetwork(https);

      expect(await isUrlAccessible("https://example.com/image.webp")).toBe(true);
      expect(send).toHaveBeenCalledTimes(1);
      const [url, options] = send.mock.calls[0] as unknown as [
        URL,
        http.RequestOptions,
      ];
      expect(url.href).toBe("https://example.com/image.webp");
      expect(options).toMatchObject({ method: "HEAD", agent: false });
      expect(options.lookup).toBe(publicAddressLookup);
      expect(options.signal).toBeInstanceOf(AbortSignal);
      expect(response.destroyed).toBe(true);
      expect(request.destroyed).toBe(true);
    },
  );

  it("counts a redirect as reachable without following it", async () => {
    response.statusCode = 302;
    response.headers = { location: "http://169.254.169.254/latest/meta-data/" };
    const sendHttps = mockNetwork(https);
    const sendHttp = vi.spyOn(http, "request");

    expect(await isUrlAccessible("https://example.com/moved")).toBe(true);
    expect(sendHttps).toHaveBeenCalledTimes(1);
    expect(sendHttp).not.toHaveBeenCalled();
  });

  it("probes http links over http", async () => {
    const send = mockNetwork(http);

    expect(await isUrlAccessible("http://example.com/page")).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(["http://0.gravatar.com/avatar/x", "https://10.example.com/"])(
    "probes %s, whose hostname only looks like a private address",
    async (url) => {
      const send = mockNetwork(url.startsWith("https:") ? https : http);

      expect(await isUrlAccessible(url)).toBe(true);
      expect(send).toHaveBeenCalledTimes(1);
    },
  );

  it("rejects a failed request", async () => {
    const send = mockNetwork(https);
    send.mockImplementation((() => {
      queueMicrotask(() => request.emit("error", new Error("ECONNRESET")));
      return request;
    }) as never);

    expect(await isUrlAccessible("https://example.com/")).toBe(false);
  });

  it.each(["http://%zz@example.com/", "https://user:%zz@example.com/"])(
    "treats malformed credentials in %s as unreachable",
    async (url) => {
      await expect(isUrlAccessible(url)).resolves.toBe(false);
    },
  );

  it.each(["127.0.0.1", "::1", "::ffff:127.0.0.1", "169.254.169.254"])(
    "refuses a host resolving to private address %s at connect time",
    async (address) => {
      answers = [
        { address: "93.184.216.34", family: 4 },
        { address, family: address.includes(":") ? 6 : 4 },
      ];
      const onResponse = vi.fn();
      mockNetwork(https);
      response.on("data", onResponse);

      expect(await isUrlAccessible("https://rebind.example/")).toBe(false);
      expect(dns.lookup).toHaveBeenCalledWith(
        "rebind.example",
        { all: true },
        expect.any(Function),
      );
      expect(onResponse).not.toHaveBeenCalled();
    },
  );

  it.each([
    "http://127.0.0.1/private",
    "http://2130706433/private",
    "http://[::1]/private",
    "http://[::ffff:127.0.0.1]/private",
    "http://169.254.169.254/latest/meta-data/",
    "ftp://example.com/file",
    "not a url",
  ])("refuses %s before making a request", async (url) => {
    const sendHttp = vi.spyOn(http, "request");
    const sendHttps = vi.spyOn(https, "request");

    expect(await isUrlAccessible(url)).toBe(false);
    expect(sendHttp).not.toHaveBeenCalled();
    expect(sendHttps).not.toHaveBeenCalled();
  });

  it("never connects to a private address a hostname resolves to", async () => {
    const received = vi.fn();
    const server = http.createServer((_req, res) => {
      received();
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    vi.spyOn(dns, "lookup").mockImplementation(((
      _host: string,
      _options: dns.LookupAllOptions,
      callback: (error: NodeJS.ErrnoException | null, a: dns.LookupAddress[]) => void,
    ) => {
      queueMicrotask(() => callback(null, [{ address: "127.0.0.1", family: 4 }]));
    }) as never);

    try {
      expect(await isUrlAccessible(`http://internal.example:${port}/`)).toBe(false);
      expect(received).not.toHaveBeenCalled();
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
