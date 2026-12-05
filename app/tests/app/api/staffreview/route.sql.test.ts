import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import * as ai from "ai";
import { eq } from "drizzle-orm";
import { GET } from "@/app/api/staffreview/route";
import { gameSetting, userData, userReview } from "@/drizzle/schema";
import * as comments from "@/routers/comments";
import { reportsRouter } from "@/server/api/routers/reports";
import { insertUsers } from "../../../setup/factories";
import {
  resetServerModuleStubs,
  stubCronAuth,
  stubDatabase,
} from "../../../setup/serverModules";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const TIMER_NAME = "timer-720h";
const LAST_RUN = new Date(Date.now() - 40 * 24 * 3600 * 1000);

const request = () => new Request("https://example.com/api/staffreview");

const readTimer = async () => {
  const db = await getTestDatabase();
  const [row] = await db
    .select()
    .from(gameSetting)
    .where(eq(gameSetting.name, TIMER_NAME));
  return row;
};

describeWithDatabase("staff review summaries", () => {
  beforeEach(async () => {
    await resetTables(gameSetting, userData, userReview);
    const db = await getTestDatabase();
    await insertUsers([
      { userId: "reviewed", username: "Reviewed", role: "MODERATOR" },
      { userId: "unreviewed", username: "Unreviewed", role: "MODERATOR" },
      { userId: "second", username: "Second", role: "MODERATOR" },
    ] as never);
    await db.insert(userReview).values({
      id: "review-1",
      authorUserId: "author",
      targetUserId: "reviewed",
      review: "Helpful and quick to respond",
      authorIp: "127.0.0.1",
    });
    await db.insert(userReview).values({
      id: "review-2",
      authorUserId: "author",
      targetUserId: "second",
      review: "Slow to answer tickets",
      authorIp: "127.0.0.1",
    });
    await db
      .insert(gameSetting)
      .values({ id: "staff-timer", name: TIMER_NAME, time: LAST_RUN, value: 0 });
    stubDatabase(db);
    stubCronAuth(() => null);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(Sentry, "captureException").mockReturnValue("test-event");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetServerModuleStubs();
  });

  it("summarizes only staff who received reviews", async () => {
    const model = vi
      .spyOn(ai, "generateText")
      .mockResolvedValue({ text: "<strong>Strengths:</strong>" } as never);
    const convo = vi
      .spyOn(comments, "createConvo")
      .mockResolvedValue(undefined as never);
    expect((await GET(request())).status).toBe(200);
    expect(model).toHaveBeenCalledTimes(2);
    expect(convo).toHaveBeenCalledTimes(2);
    expect(convo.mock.calls.map(([input]) => input.receiverUserIds).sort()).toEqual([
      ["reviewed"],
      ["second"],
    ]);
  });

  it("summarizes current plain text and legacy rich feedback while excluding replaced and rating-only reviews", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId: "author", username: "ReviewAuthor", role: "USER" }]);
    await db.update(userReview).set({ createdAt: new Date(Date.now() - 10_000) });
    const caller = await callerFor(reportsRouter, "author");
    const review = "Please help <new player>.\n\nKeep  &lt;examples&gt; intact.";
    expect(
      await caller.upsertStaffReview({
        staffUserId: "reviewed",
        positive: true,
        review,
      }),
    ).toMatchObject({ success: true });
    expect(
      await caller.upsertStaffReview({
        staffUserId: "second",
        positive: false,
        review: "",
      }),
    ).toMatchObject({ success: true });
    await db.insert(userReview).values({
      id: "legacy-rich-review",
      authorUserId: "another-author",
      targetUserId: "reviewed",
      authorIp: "127.0.0.1",
      review:
        '<p>Helpful <strong>explanations</strong></p><p>Clear answers</p><script>hidden-script</script><img src="https://tracker.example/pixel">',
    });
    const model = vi
      .spyOn(ai, "generateText")
      .mockResolvedValue({ text: "Helpful" } as never);
    const convo = vi
      .spyOn(comments, "createConvo")
      .mockResolvedValue(undefined as never);

    expect((await GET(request())).status).toBe(200);
    expect(model).toHaveBeenCalledTimes(1);
    const prompt = model.mock.calls[0]?.[0].prompt;
    expect(prompt).toContain(review);
    expect(prompt).toContain("Helpful explanations\nClear answers");
    for (const excluded of [
      "Helpful and quick",
      "Slow to answer",
      "hidden-script",
      "tracker.example",
      "&amp;lt;",
    ])
      expect(prompt).not.toContain(excluded);
    expect(convo).toHaveBeenCalledTimes(1);
    expect(convo.mock.calls[0]?.[0].receiverUserIds).toEqual(["reviewed"]);
  });

  it("hands the period back when a summary fails", async () => {
    vi.spyOn(ai, "generateText").mockRejectedValue(new Error("model unavailable"));
    const convo = vi
      .spyOn(comments, "createConvo")
      .mockResolvedValue(undefined as never);
    expect((await GET(request())).status).toBe(500);
    expect(convo).not.toHaveBeenCalled();
    expect((await readTimer())?.time.getTime()).toBe(LAST_RUN.getTime());
  });

  it("retries all summaries when one model fails before any delivery", async () => {
    vi.spyOn(ai, "generateText").mockImplementation((async ({
      prompt,
    }: {
      prompt: string;
    }) => {
      if (prompt.includes("Slow to answer")) throw new Error("model unavailable");
      return { text: "<strong>Strengths:</strong>" };
    }) as never);
    const convo = vi
      .spyOn(comments, "createConvo")
      .mockResolvedValue(undefined as never);
    expect((await GET(request())).status).toBe(500);
    expect(convo).not.toHaveBeenCalled();
    expect((await readTimer())?.time.getTime()).toBe(LAST_RUN.getTime());

    vi.spyOn(ai, "generateText").mockResolvedValue({ text: "Helpful" } as never);
    expect((await GET(request())).status).toBe(200);
    expect(convo).toHaveBeenCalledTimes(2);
    expect((await readTimer())?.time.getTime()).not.toBe(LAST_RUN.getTime());
  });
});
