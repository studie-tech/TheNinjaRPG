import { afterEach, expect, it, vi } from "bun:test";
import { GET } from "@/app/api/splash/thumbnail/route";

const request = (id = "FozRfi7-OWc") =>
  new Request(`https://game.test/api/splash/thumbnail?id=${id}`, {
    headers: { Cookie: "session=private" },
  });

afterEach(() => {
  vi.restoreAllMocks();
});

it("rejects malformed video IDs without fetching anything", async () => {
  const fetchImage = vi.spyOn(globalThis, "fetch");
  for (const id of ["", "../bad-path", "https://other.test", "FozRfi7-OWc%2F"]) {
    expect((await GET(request(id))).status).toBe(400);
  }
  expect(fetchImage).not.toHaveBeenCalled();
});

it("serves a cacheable thumbnail without forwarding cookies in either direction", async () => {
  const fetchImage = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response("poster", {
      headers: { "Content-Type": "image/webp", "Set-Cookie": "tracking=1" },
    }),
  );
  const result = await GET(request());
  expect(fetchImage).toHaveBeenCalledWith(
    "https://i.ytimg.com/vi_webp/FozRfi7-OWc/maxresdefault.webp",
    { redirect: "error", signal: expect.any(AbortSignal) },
  );
  expect(result.headers.get("content-type")).toBe("image/webp");
  expect(result.headers.get("cache-control")).toContain("s-maxage=");
  expect(result.headers.has("set-cookie")).toBe(false);
  expect(await result.text()).toBe("poster");
});

it("uses the standard thumbnail when the high resolution image is missing", async () => {
  const fetchImage = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(
      new Response("standard", { headers: { "Content-Type": "image/jpeg" } }),
    );
  const result = await GET(request());
  expect(fetchImage.mock.calls[1]?.[0]).toBe(
    "https://i.ytimg.com/vi/FozRfi7-OWc/hqdefault.jpg",
  );
  expect(result.headers.get("content-type")).toBe("image/jpeg");
  expect(await result.text()).toBe("standard");
});

it("keeps unavailable and non-image responses out of the cache", async () => {
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(
      new Response("error", { headers: { "Content-Type": "text/html" } }),
    )
    .mockRejectedValueOnce(new Error("offline"));
  for (const status of [404, 502, 502]) {
    const result = await GET(request());
    expect(result.status).toBe(status);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(result.body).toBeNull();
  }
});
