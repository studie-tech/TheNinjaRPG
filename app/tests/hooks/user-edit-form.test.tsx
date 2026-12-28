import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { UserRanks } from "@/drizzle/constants";
import { type EditUserProfile, useUserEditForm } from "@/hooks/profile";

const user: EditUserProfile = {
  username: "Kakashi",
  bloodlineId: "sharingan",
  bloodlineReskinId: null,
  sageModeId: null,
  villageId: "leaf",
  role: "USER",
  rank: "JONIN",
  jutsus: [],
  items: [],
  expectedItems: [],
  reason: "",
};
const names = (prefix: string) => [
  { id: `${prefix}-1`, name: `${prefix} one`, image: "" },
];
const loadedQueryData: Record<string, unknown> = {
  "jutsu.getAllNames": [{ id: "chidori", name: "Chidori", image: "" }],
  "item.getAllNames": names("item"),
  "bloodline.getAllNames": names("bloodline"),
  "sageMode.getAllNames": names("sage"),
  "bloodline.getReskinsForBloodline": [
    { id: "reskin", name: "Mangekyo", image: "mangekyo.png", extra: "dropped" },
  ],
  "village.getAllNames": names("village"),
  "jutsu.getPublicUserJutsus": [{ jutsuId: "chidori", level: 7 }],
};
let queryData: Record<string, unknown> = {};
const queryCalls: { path: string; input: unknown; options: unknown }[] = [];

beforeEach(() => {
  queryCalls.length = 0;
  queryData = { ...loadedQueryData };
  const procedure = (path: string) => ({
    useQuery: (input: unknown, options: unknown) => {
      queryCalls.push({ path, input, options });
      return { data: queryData[path], isPending: false };
    },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    jutsu: {
      getAllNames: procedure("jutsu.getAllNames"),
      getPublicUserJutsus: procedure("jutsu.getPublicUserJutsus"),
    },
    item: { getAllNames: procedure("item.getAllNames") },
    bloodline: {
      getAllNames: procedure("bloodline.getAllNames"),
      getReskinsForBloodline: procedure("bloodline.getReskinsForBloodline"),
    },
    sageMode: { getAllNames: procedure("sageMode.getAllNames") },
    village: { getAllNames: procedure("village.getAllNames") },
    profile: {
      updateUser: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useUserEditForm form entries", () => {
  it("preserves saved profile edits and omits stale items after a skipped removal and a grant", async () => {
    const message = "Skipped the item removal because the inventory changed";
    const saved = { success: true, message: "Saved" };
    let response: client.RouterOutputs["profile"]["updateUser"] = {
      success: true,
      skippedItemRemovals: 1,
      message,
    };
    const invalidateItems = vi.fn();
    const invalidateProfile = vi.fn();
    const invalidateJutsus = vi.fn();
    type Submission = client.RouterInputs["profile"]["updateUser"];
    const submissions: Submission[] = [];
    Object.assign(client.api, {
      useUtils: () => ({
        item: { getPublicUserItems: { invalidate: invalidateItems } },
        profile: {
          getUser: {
            getData: () => ({ userData: { userId: "staff", role: "OWNER" } }),
          },
          getPublicUser: { invalidate: invalidateProfile },
        },
        jutsu: { getPublicUserJutsus: { invalidate: invalidateJutsus } },
      }),
      profile: {
        updateUser: {
          useMutation: ({
            onSuccess,
          }: {
            onSuccess: (data: typeof response, submitted: Submission) => void;
          }) => ({
            mutate: (submitted: Submission) => {
              submissions.push(submitted);
              onSuccess(response, submitted);
            },
            isPending: false,
          }),
        },
      },
    });
    const expectedItems = [
      { id: "stack-1", itemId: "item-1", quantity: 7 },
      { id: "stack-2", itemId: "removed", quantity: 1 },
    ];
    const target = {
      ...user,
      jutsus: ["chidori"],
      items: ["item-1", "removed"],
      expectedItems,
      rankedLp: 23,
    };
    const { result, rerender } = renderHook(
      (profile: EditUserProfile) =>
        useUserEditForm("user-1", profile, {
          canEditItems: true,
          canEditJutsus: true,
          canEditRank: true,
          canEditRankedLp: true,
        }),
      { initialProps: target },
    );
    await act(async () => {
      result.current.form.setValue("items", ["item-2"]);
      result.current.form.setValue("rankedLp", 144);
      result.current.form.setValue("reason", "Replace an incorrect reward");
      await result.current.handleUserSubmit();
    });
    expect(invalidateItems).toHaveBeenCalledWith({ userId: "user-1" });
    expect(invalidateProfile).toHaveBeenCalledWith({ userId: "user-1" });
    expect(invalidateJutsus).not.toHaveBeenCalled();
    expect(submissions[0]?.data.jutsus).toBeUndefined();
    expect(result.current.form.getValues("jutsus")).toEqual(target.jutsus);
    expect(result.current.saveFeedback?.message).toBe(message);
    expect(result.current.form.getValues("items")).toEqual(target.items);
    expect(result.current.form.getValues("reason")).toBe("");
    response = saved;
    // A failed refresh leaves the reviewed list in place after a partial removal.
    await act(async () => {
      result.current.form.setValue("rank", "CHUNIN");
      result.current.form.setValue("reason", "Correct the player's rank");
      await result.current.handleUserSubmit();
    });
    expect(invalidateItems).toHaveBeenCalledTimes(1);
    expect(result.current.form.getValues("reason")).toBe("");
    response = { success: false, message: "The inventory changed" };
    await act(async () => {
      result.current.form.setValue("items", [...target.items, "new-grant"]);
      result.current.form.setValue("reason", "Grant a separate reward");
      await result.current.handleUserSubmit();
    });
    expect(invalidateItems).toHaveBeenCalledTimes(2);
    const refreshed = expectedItems.map((stack) => ({ ...stack, quantity: 8 }));
    rerender({ ...target, expectedItems: refreshed });
    expect(submissions).toHaveLength(3);
    expect(result.current.form.getValues("items")).toEqual(target.items);
    expect(result.current.form.getValues("reason")).toBe("Grant a separate reward");
    response = saved;
    await act(async () => {
      result.current.form.setValue("items", []);
      result.current.form.setValue("reason", "Clear the reviewed inventory");
      await result.current.handleUserSubmit();
    });
    expect(
      submissions.map(({ data, expectedItems }) => [data.items, expectedItems]),
    ).toEqual([
      [["item-2"], expectedItems],
      [undefined, undefined],
      [[...target.items, "new-grant"], expectedItems],
      [[], refreshed],
    ]);
    expect(invalidateItems).toHaveBeenCalledTimes(3);
    expect(submissions[1]?.data).toMatchObject({ rank: "CHUNIN", rankedLp: 144 });

    // The clear succeeded but the profile still shows the old stacks.
    await act(async () => {
      result.current.form.setValue("rankedLp", 201);
      result.current.form.setValue("reason", "Correct the player's points");
      await result.current.handleUserSubmit();
    });
    expect(submissions[4]?.data.rankedLp).toBe(201);
    expect(submissions[4]?.data.items).toBeUndefined();
    expect(submissions[4]?.expectedItems).toBeUndefined();
    await act(async () => {
      result.current.form.setValue("reason", "No further changes");
      await result.current.handleUserSubmit();
    });
    expect(submissions).toHaveLength(5);

    // Reverting the selection is an explicit edit and still needs the reviewed stacks.
    response = { success: false, message: "The inventory changed" };
    await act(async () => {
      result.current.form.setValue("items", target.items);
      result.current.form.setValue("reason", "Restore the previous rewards");
      await result.current.handleUserSubmit();
    });
    expect(submissions[5]?.data.items).toEqual(target.items);
    expect(submissions[5]?.expectedItems).toEqual(refreshed);
    expect(invalidateJutsus).not.toHaveBeenCalled();
    expect(submissions.every(({ data }) => data.jutsus === undefined)).toBe(true);

    response = saved;
    await act(async () => {
      result.current.form.setValue("items", []);
      result.current.form.setValue("jutsus", []);
      result.current.form.setValue("reason", "Clear the reviewed jutsus");
      await result.current.handleUserSubmit();
    });
    expect(submissions[6]?.data.jutsus).toEqual([]);
    expect(submissions[6]?.data.items).toBeUndefined();
    expect(invalidateJutsus).toHaveBeenCalledWith({ userId: "user-1" });
  });

  it("preserves unrelated drafts across stack changes and omits refreshed items on save", async () => {
    const mutate =
      vi.fn<(input: client.RouterInputs["profile"]["updateUser"]) => void>();
    Object.assign(client.api.profile.updateUser, {
      useMutation: () => ({ mutate, isPending: false }),
    });
    const first = { id: "stack-1", itemId: "item-1", quantity: 7 };
    const grant = { id: "stack-2", itemId: "item-2", quantity: 1 };
    const { result, rerender } = renderHook(
      ({ expectedItems, rankedLp }) =>
        useUserEditForm(
          "user-1",
          {
            ...user,
            items: expectedItems.map((stack) => stack.itemId),
            expectedItems,
            rankedLp,
          },
          { canEditItems: true, canEditRankedLp: true },
        ),
      { initialProps: { expectedItems: [first], rankedLp: 23 } },
    );
    const reason = "Correct the player's points and inventory";
    act(() => {
      const { setValue } = result.current.form;
      setValue("items", [], { shouldDirty: true });
      setValue("rankedLp", 144, { shouldDirty: true });
      setValue("reason", reason, { shouldDirty: true });
    });
    rerender({ expectedItems: [{ ...first }], rankedLp: 23 });
    expect(result.current.form.getValues("items")).toEqual([]);
    const toppedUp = { ...first, quantity: 8 };
    rerender({ expectedItems: [toppedUp], rankedLp: 23 });
    expect(result.current.form.getValues()).toMatchObject({
      items: ["item-1"],
      rankedLp: 144,
      reason,
    });
    expect(result.current.form.getFieldState("items").isDirty).toBe(false);
    expect(result.current.form.getFieldState("rankedLp").isDirty).toBe(true);

    act(() => result.current.form.setValue("items", [], { shouldDirty: true }));
    rerender({ expectedItems: [toppedUp, grant], rankedLp: 23 });
    expect(result.current.form.getValues("items")).toEqual(["item-1", "item-2"]);
    expect(result.current.form.getFieldState("items").isDirty).toBe(false);
    await act(async () => {
      await result.current.handleUserSubmit();
    });
    expect(mutate).toHaveBeenCalledTimes(1);
    const submitted = mutate.mock.calls[0]?.[0];
    expect(submitted?.data).toMatchObject({ rankedLp: 144, reason });
    expect(submitted?.data.items).toBeUndefined();
    expect(submitted?.expectedItems).toBeUndefined();

    // A concurrent profile edit still replaces the outdated draft.
    rerender({ expectedItems: [first], rankedLp: 42 });
    expect(result.current.form.getValues("rankedLp")).toBe(42);
    expect(result.current.form.getFieldState("rankedLp").isDirty).toBe(false);
  });

  it("keeps the reason without saving when a stack refresh cancels the only edit", async () => {
    const mutate = vi.fn();
    Object.assign(client.api.profile.updateUser, {
      useMutation: () => ({ mutate, isPending: false }),
    });
    const { result, rerender } = renderHook(
      (quantity: number) =>
        useUserEditForm(
          "user-1",
          {
            ...user,
            items: ["item-1"],
            expectedItems: [{ id: "stack-1", itemId: "item-1", quantity }],
          },
          { canEditItems: true },
        ),
      { initialProps: 7 },
    );
    const reason = "Remove an incorrect reward";
    act(() => {
      result.current.form.setValue("items", [], { shouldDirty: true });
      result.current.form.setValue("reason", reason, { shouldDirty: true });
    });
    rerender(8);
    await act(async () => {
      await result.current.handleUserSubmit();
    });
    expect(mutate).not.toHaveBeenCalled();
    expect(result.current.saveFeedback?.message).toBe("No unsaved changes");
    expect(result.current.form.getValues()).toMatchObject({
      items: ["item-1"],
      reason,
    });
  });

  it("lists every permitted field in order with its options", () => {
    const { result } = renderHook(() =>
      useUserEditForm("user-1", user, {
        canEditUsername: true,
        canEditBloodline: true,
        canEditVillage: true,
        canEditRank: true,
        canEditJutsus: true,
        canEditItems: true,
        canEditStaffAccountFlag: true,
        canEditUserRoles: ["USER", "MODERATOR"],
        canEditRankedLp: true,
      }),
    );
    expect<unknown>(result.current.formData).toEqual([
      { id: "username", type: "text" },
      { id: "role", type: "str_array", values: ["USER", "MODERATOR"] },
      { id: "rank", type: "str_array", values: UserRanks },
      { id: "isElder", label: "Elder position", type: "boolean" },
      {
        id: "bloodlineId",
        type: "db_values",
        values: names("bloodline"),
        resetButton: true,
      },
      {
        id: "bloodlineReskinId",
        type: "db_values",
        label: "Bloodline Reskin",
        resetButton: true,
        values: [
          { id: "", name: "None", image: "" },
          { id: "reskin", name: "Mangekyo", image: "mangekyo.png" },
        ],
      },
      {
        id: "sageModeId",
        type: "db_values",
        label: "Sage Mode",
        resetButton: true,
        values: [{ id: "", name: "None", image: "" }, ...names("sage")],
      },
      {
        id: "villageId",
        type: "db_values",
        values: names("village"),
        resetButton: true,
      },
      { id: "staffAccount", type: "boolean", label: "Staff Benefits" },
      { id: "rankedLp", type: "number", label: "Ranked LP" },
      {
        id: "jutsus",
        type: "db_values",
        multiple: true,
        doubleWidth: true,
        values: [{ id: "chidori", name: "Chidori (7)", image: "" }],
      },
      {
        id: "items",
        type: "db_values",
        values: names("item"),
        multiple: true,
        doubleWidth: true,
      },
      { id: "reason", type: "textarea", doubleWidth: true },
    ]);
    expect(
      queryCalls.find((call) => call.path === "bloodline.getReskinsForBloodline"),
    ).toEqual({
      path: "bloodline.getReskinsForBloodline",
      input: { bloodlineId: "sharingan" },
      options: { enabled: true },
    });
  });

  it("offers only the reason without permissions, or with an empty role list", () => {
    for (const permissions of [{}, { canEditUserRoles: [] }]) {
      const { result } = renderHook(() => useUserEditForm("user-1", user, permissions));
      expect<unknown>(result.current.formData).toEqual([
        { id: "reason", type: "textarea", doubleWidth: true },
      ]);
    }
  });

  it("keeps the reskin and sage choices to None while their lists are loading", () => {
    queryData["bloodline.getReskinsForBloodline"] = undefined;
    queryData["sageMode.getAllNames"] = undefined;
    queryData["bloodline.getAllNames"] = undefined;
    const { result } = renderHook(() =>
      useUserEditForm("user-1", user, { canEditBloodline: true }),
    );
    expect<unknown>(
      result.current.formData
        .slice(0, 3)
        .map((entry) => "values" in entry && entry.values),
    ).toEqual([
      [],
      [{ id: "", name: "None", image: "" }],
      [{ id: "", name: "None", image: "" }],
    ]);
  });
});
