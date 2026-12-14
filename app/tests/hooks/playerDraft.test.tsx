import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { usePlayerDraft } from "@/hooks/usePlayerDraft";
import { PlayerDraftNotice } from "@/layout/PlayerDraftNotice";
import {
  playerDraftKey,
  readPlayerDraft,
  syncPlayerDraftSession,
  writePlayerDraft,
} from "@/libs/playerDrafts";
import { swapProperty } from "../setup/browserGlobals";

type Writing = { body: string; subject: string; rating?: number; unrelated?: string };
const defaults = { body: "", subject: "", rating: undefined };
const useEditor = ({
  owner = "alice",
  scope = "ticket:new",
}: {
  owner?: string;
  scope?: string;
} = {}) => {
  const form = useForm<Writing>({ defaultValues: defaults });
  const draft = usePlayerDraft({
    form,
    ownerId: owner,
    scope,
    fields: ["body", "subject", "rating"],
  });
  return { form, draft };
};
beforeEach(() => sessionStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([
  "survey:one",
  "new-conversation:friend",
  "conversation:private",
  "conversation:support",
  "forum:reply",
  "report:post",
])(
  "recovers writing and companion fields after a combat-style unmount or reload (%s)",
  (scope) => {
    const editor = renderHook(() => useEditor({ scope }));
    act(() => {
      editor.result.current.form.setValue("body", "A long unfinished message.");
      editor.result.current.form.setValue("subject", "My subject");
      editor.result.current.form.setValue("rating", 4);
    });
    // The change is durable immediately, without waiting for unmount cleanup or a debounce.
    expect(
      readPlayerDraft(playerDraftKey("alice", scope), ["body", "subject", "rating"])
        ?.values.body,
    ).toBe("A long unfinished message.");
    editor.unmount();
    const recovered = renderHook(() => useEditor({ scope }));
    expect(recovered.result.current.form.getValues()).toEqual({
      body: "A long unfinished message.",
      subject: "My subject",
      rating: 4,
    });
    expect(recovered.result.current.draft.restored).toBe(true);
  },
);

it("isolates accounts and destinations when the same form instance changes identity", () => {
  const editor = renderHook((props) => useEditor(props), {
    initialProps: { owner: "alice", scope: "thread:a" },
  });
  act(() => editor.result.current.form.setValue("body", "Alice private draft"));
  editor.rerender({ owner: "bob", scope: "thread:a" });
  expect(editor.result.current.form.getValues("body")).toBe("");
  act(() => editor.result.current.form.setValue("body", "Bob private draft"));
  editor.rerender({ owner: "alice", scope: "thread:b" });
  expect(editor.result.current.form.getValues("body")).toBe("");
  editor.rerender({ owner: "alice", scope: "thread:a" });
  expect(editor.result.current.form.getValues("body")).toBe("Alice private draft");
  expect(
    readPlayerDraft(playerDraftKey("bob", "thread:a"), ["body", "subject", "rating"])
      ?.values.body,
  ).toBe("Bob private draft");
});

it("retains failed sends and clears only a confirmed unchanged submission", () => {
  const { result } = renderHook(() => useEditor());
  act(() => result.current.form.setValue("body", "Send this message"));
  const receipt = result.current.draft.prepare();
  expect(result.current.form.getValues("body")).toBe("Send this message");
  // A failure has no acknowledgement and therefore keeps both form and stored writing.
  expect(sessionStorage.getItem(receipt.key!)).not.toBeNull();
  act(() => {
    expect(result.current.draft.complete(receipt)).toBe(true);
  });
  expect(sessionStorage.getItem(receipt.key!)).toBeNull();
  expect(result.current.form.getValues("body")).toBe("");
});

it("a late success after unmount removes its own draft but preserves newer writing", () => {
  const original = renderHook(() => useEditor());
  act(() => original.result.current.form.setValue("body", "Submitted text"));
  const receipt = original.result.current.draft.prepare();
  original.unmount();
  const reopened = renderHook(() => useEditor());
  act(() => reopened.result.current.form.setValue("body", "Newer writing"));
  act(() => original.result.current.draft.complete(receipt));
  expect(reopened.result.current.form.getValues("body")).toBe("Newer writing");
  expect(
    readPlayerDraft(receipt.key!, ["body", "subject", "rating"])?.values.body,
  ).toBe("Newer writing");
  const submitted = reopened.result.current.draft.prepare();
  reopened.unmount();
  act(() => reopened.result.current.draft.complete(submitted));
  expect(sessionStorage.getItem(submitted.key!)).toBeNull();
});

it.each([false, true])(
  "preserves newer unsaved writing when an older send succeeds (reopened: %s)",
  async (reopen) => {
    const original = renderHook(() => useEditor());
    act(() => original.result.current.form.setValue("body", "Submitted text"));
    const receipt = original.result.current.draft.prepare();
    if (reopen) original.unmount();
    const editor = reopen ? renderHook(() => useEditor()) : original;
    const storage = window.sessionStorage;
    const restore = swapProperty(window, "sessionStorage", {
      getItem: storage.getItem.bind(storage),
      removeItem: storage.removeItem.bind(storage),
      setItem() {
        throw Error("full");
      },
    });
    try {
      await act(async () =>
        editor.result.current.form.setValue("body", "Newer unsaved writing"),
      );
      expect(editor.result.current.draft.available).toBe(false);
      act(() => original.result.current.draft.complete(receipt));
      expect(editor.result.current.form.getValues("body")).toBe(
        "Newer unsaved writing",
      );
      expect(sessionStorage.getItem(receipt.key!)).toBeNull();
    } finally {
      cleanup();
      restore();
    }
  },
);

it("does not clear another account after a pending submission switches owner", () => {
  const editor = renderHook((props) => useEditor(props), {
    initialProps: { owner: "alice" },
  });
  act(() => editor.result.current.form.setValue("body", "Alice sends"));
  const receipt = editor.result.current.draft.prepare();
  editor.rerender({ owner: "bob" });
  act(() => editor.result.current.form.setValue("body", "Bob keeps"));
  act(() => {
    expect(editor.result.current.draft.complete(receipt)).toBe(false);
  });
  expect(editor.result.current.form.getValues("body")).toBe("Bob keeps");
});

it("expiry, malformed data and mismatched field types are discarded without breaking the editor", () => {
  const key = playerDraftKey("alice", "ticket:new");
  for (const raw of [
    "{broken",
    JSON.stringify({
      version: 1,
      id: "old",
      updatedAt: Date.now() - 86400001,
      values: { body: "Expired" },
    }),
    JSON.stringify({
      version: 1,
      id: "bad",
      updatedAt: Date.now(),
      values: { body: ["not text"] },
    }),
  ]) {
    sessionStorage.setItem(key, raw);
    const editor = renderHook(() => useEditor());
    expect(editor.result.current.form.getValues("body")).toBe("");
    expect(sessionStorage.getItem(key)).toBeNull();
    editor.unmount();
  }
});

it("unavailable or full browser storage leaves the writing usable and reports the limitation", async () => {
  const restore = swapProperty(window, "sessionStorage", {
    getItem() {
      throw Error("blocked");
    },
    setItem() {
      throw Error("full");
    },
    removeItem() {
      throw Error("blocked");
    },
  });
  try {
    function Editor() {
      const { form, draft } = useEditor();
      return (
        <>
          <textarea aria-label="Writing" {...form.register("body")} />
          <PlayerDraftNotice draft={draft} />
        </>
      );
    }
    const view = render(<Editor />);
    fireEvent.change(view.getByRole("textbox"), {
      target: { value: "Still editable" },
    });
    expect(await view.findByText(/Draft recovery is unavailable/)).toBeTruthy();
    expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "Still editable",
    );
    fireEvent.click(view.getByRole("button", { name: "Discard draft" }));
    expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
  } finally {
    cleanup();
    restore();
  }
});

it("same-session reload preserves drafts; confirmed sign-out or switching clears them", () => {
  syncPlayerDraftSession("session-a");
  const key = playerDraftKey("alice", "ticket:new");
  writePlayerDraft(key, { body: "Private" }, { body: "" });
  syncPlayerDraftSession("session-a");
  expect(sessionStorage.getItem(key)).not.toBeNull();
  syncPlayerDraftSession("session-b");
  expect(sessionStorage.getItem(key)).toBeNull();
  writePlayerDraft(key, { body: "Private" }, { body: "" });
  syncPlayerDraftSession(null);
  expect(sessionStorage.getItem(key)).toBeNull();
});

it("explicit discard clears the form and does not resurrect it on remount", () => {
  const editor = renderHook(() => useEditor());
  act(() => editor.result.current.form.setValue("body", "Discard me"));
  act(() => editor.result.current.draft.discard());
  editor.unmount();
  const next = renderHook(() => useEditor());
  expect(next.result.current.form.getValues("body")).toBe("");
  expect(next.result.current.draft.hasDraft).toBe(false);
});

it.each([false, true])(
  "a late acknowledgement preserves edits that return to the same words (storage blocked: %s)",
  async (blocked) => {
    const storage = window.sessionStorage;
    const restore = blocked
      ? swapProperty(window, "sessionStorage", {
          getItem: storage.getItem.bind(storage),
          removeItem: storage.removeItem.bind(storage),
          setItem() {
            throw Error("quota");
          },
        })
      : () => {};
    try {
      const { result } = renderHook(() => useEditor());
      await act(async () => result.current.form.setValue("body", "Same words"));
      const sent = result.current.draft.prepare();
      expect(sent.receipt === null).toBe(blocked);
      await act(async () => result.current.form.setValue("body", "Different words"));
      await act(async () => result.current.form.setValue("body", "Same words"));
      act(() => expect(result.current.draft.complete(sent)).toBe(false));
      expect(result.current.form.getValues("body")).toBe("Same words");
      if (!blocked) expect(sessionStorage.getItem(sent.key!)).not.toBeNull();
    } finally {
      cleanup();
      restore();
    }
  },
);

it("acknowledges unchanged unsaved writing despite repeated and unrelated form notifications", async () => {
  const storage = window.sessionStorage;
  const restore = swapProperty(window, "sessionStorage", {
    getItem: storage.getItem.bind(storage),
    removeItem: storage.removeItem.bind(storage),
    setItem() {
      throw Error("quota");
    },
  });
  try {
    const { result } = renderHook(() => useEditor());
    await act(async () => result.current.form.setValue("body", "Unchanged writing"));
    const sent = result.current.draft.prepare();
    expect(sent.receipt).toBeNull();
    await act(async () => {
      result.current.form.setValue("body", "Unchanged writing");
      result.current.form.setValue("unrelated", "Not part of this draft");
      await result.current.form.trigger("body");
    });
    act(() => expect(result.current.draft.complete(sent)).toBe(true));
    expect(result.current.form.getValues("body")).toBe("");
    expect(result.current.form.getValues("unrelated")).toBe("Not part of this draft");
  } finally {
    cleanup();
    restore();
  }
});

it.each(["same", "reopened", "sibling"] as const)(
  "preserves saved writing edited away and back while storage is blocked (%s surface)",
  async (surface) => {
    const original = renderHook(() => useEditor());
    act(() => original.result.current.form.setValue("body", "Saved A"));
    const sent = original.result.current.draft.prepare();
    expect(sent.receipt).not.toBeNull();
    if (surface === "reopened") original.unmount();
    const editor = surface === "same" ? original : renderHook(() => useEditor());
    const storage = window.sessionStorage;
    const restore = swapProperty(window, "sessionStorage", {
      getItem: storage.getItem.bind(storage),
      removeItem: storage.removeItem.bind(storage),
      setItem() {
        throw Error("quota");
      },
    });
    try {
      await act(async () => editor.result.current.form.setValue("body", "Unsaved B"));
      await act(async () => editor.result.current.form.setValue("body", "Saved A"));
      // Neither redundant selected values nor unrelated notifications can reclaim the old receipt.
      await act(async () => {
        editor.result.current.form.setValue("body", "Saved A");
        editor.result.current.form.setValue("unrelated", "Not part of this draft");
      });
      expect(editor.result.current.draft.available).toBe(false);
      expect(editor.result.current.draft.prepare().receipt).toBeNull();
      act(() => {
        expect(original.result.current.draft.complete(sent)).toBe(
          surface === "sibling",
        );
      });
      expect(editor.result.current.form.getValues("body")).toBe("Saved A");
      expect(sessionStorage.getItem(sent.key!)).toBeNull();
    } finally {
      cleanup();
      restore();
    }
  },
);

it("a global mutation acknowledgement and mounted form cleanup can share the same receipt", () => {
  const { result } = renderHook(() => useEditor());
  act(() => result.current.form.setValue("body", "Submitted"));
  const receipt = result.current.draft.prepare();
  sessionStorage.removeItem(receipt.key!);
  act(() => {
    expect(result.current.draft.complete(receipt)).toBe(true);
  });
  expect(result.current.form.getValues("body")).toBe("");
});

it("captures the submitted destination rather than a later selection", () => {
  const editor = renderHook((props) => useEditor(props), {
    initialProps: { scope: "conversation:a" },
  });
  act(() => editor.result.current.form.setValue("body", "Message for A"));
  editor.rerender({ scope: "conversation:b" });
  act(() => editor.result.current.form.setValue("body", "Message for B"));
  const receipt = editor.result.current.draft.prepare(
    { body: "Message for A", subject: "", rating: undefined },
    "conversation:a",
  );
  act(() => {
    expect(editor.result.current.draft.complete(receipt)).toBe(false);
  });
  expect(sessionStorage.getItem(playerDraftKey("alice", "conversation:a"))).toBeNull();
  expect(editor.result.current.form.getValues("body")).toBe("Message for B");
});

it("clears the exact recovered text if a pending send succeeds after the composer reopens", () => {
  const original = renderHook(() => useEditor());
  act(() => original.result.current.form.setValue("body", "Pending message"));
  const sent = original.result.current.draft.prepare();
  original.unmount();
  const reopened = renderHook(() => useEditor());
  expect(reopened.result.current.form.getValues("body")).toBe("Pending message");
  act(() => original.result.current.draft.complete(sent));
  expect(reopened.result.current.form.getValues("body")).toBe("");
  expect(sessionStorage.getItem(sent.key!)).toBeNull();
});

it("discarding one surface cannot delete newer writing in another surface of the same conversation", () => {
  const first = renderHook(() => useEditor());
  act(() => first.result.current.form.setValue("body", "First draft"));
  const second = renderHook(() => useEditor());
  act(() => second.result.current.form.setValue("body", "Newer other draft"));
  act(() => first.result.current.draft.discard());
  expect(second.result.current.form.getValues("body")).toBe("Newer other draft");
  expect(
    readPlayerDraft(playerDraftKey("alice", "ticket:new"), [
      "body",
      "subject",
      "rating",
    ])?.values.body,
  ).toBe("Newer other draft");
});

it("clears an unchanged submitted surface without changing another surface's newer draft", () => {
  const first = renderHook(() => useEditor());
  act(() => first.result.current.form.setValue("body", "Submitted writing"));
  const submitted = first.result.current.draft.prepare();
  const second = renderHook(() => useEditor());
  act(() => second.result.current.form.setValue("body", "Newer writing elsewhere"));
  const newer = sessionStorage.getItem(submitted.key!);
  act(() => first.result.current.draft.complete(submitted));
  expect(first.result.current.form.getValues("body")).toBe("");
  expect(second.result.current.form.getValues("body")).toBe("Newer writing elsewhere");
  expect(sessionStorage.getItem(submitted.key!)).toBe(newer);
});

it("acknowledges writing saved when its owner becomes available", () => {
  const editor = renderHook((props) => useEditor(props), {
    initialProps: { owner: "" },
  });
  act(() =>
    editor.result.current.form.setValue("body", "Writing started while loading"),
  );
  editor.rerender({ owner: "alice" });
  const submitted = editor.result.current.draft.prepare();
  expect(submitted.receipt).not.toBeNull();
  act(() => expect(editor.result.current.draft.complete(submitted)).toBe(true));
  expect(editor.result.current.form.getValues("body")).toBe("");
  expect(sessionStorage.getItem(submitted.key!)).toBeNull();
});

it.each(["retry", "destination"] as const)(
  "restores recovery availability after a successful %s write",
  async (change) => {
    const editor = renderHook((props) => useEditor(props), {
      initialProps: { scope: "first" },
    });
    const storage = window.sessionStorage;
    const restore = swapProperty(window, "sessionStorage", {
      getItem: storage.getItem.bind(storage),
      removeItem: storage.removeItem.bind(storage),
      setItem() {
        throw Error("quota");
      },
    });
    try {
      await act(async () => editor.result.current.form.setValue("body", "Unsent"));
      expect(editor.result.current.draft.available).toBe(false);
      restore();
      if (change === "destination") editor.rerender({ scope: "second" });
      else await act(async () => editor.result.current.form.setValue("body", "Saved"));
      expect(editor.result.current.draft.available).toBe(true);
    } finally {
      restore();
    }
  },
);

it.each(["discard", "complete"] as const)(
  "%s retires this surface's saved version after a newer write fails",
  async (action) => {
    const editor = renderHook(() => useEditor());
    act(() => editor.result.current.form.setValue("body", "Saved A"));
    const key = editor.result.current.draft.prepare().key!;
    const storage = window.sessionStorage;
    const restore = swapProperty(window, "sessionStorage", {
      getItem: storage.getItem.bind(storage),
      removeItem: storage.removeItem.bind(storage),
      setItem() {
        throw Error("quota");
      },
    });
    try {
      await act(async () => editor.result.current.form.setValue("body", "Unsaved AB"));
      const snapshot = editor.result.current.draft.prepare();
      expect(snapshot.receipt).toBeNull();
      act(() =>
        action === "complete"
          ? editor.result.current.draft.complete(snapshot)
          : editor.result.current.draft.discard(),
      );
      expect(editor.result.current.form.getValues("body")).toBe("");
      expect(sessionStorage.getItem(key)).toBeNull();
    } finally {
      restore();
    }
  },
);

it.each(["discard", "complete"] as const)(
  "%s of unsaved writing preserves a newer version saved by another surface",
  async (action) => {
    const editor = renderHook(() => useEditor());
    act(() => editor.result.current.form.setValue("body", "Saved A"));
    const storage = window.sessionStorage;
    const restore = swapProperty(window, "sessionStorage", {
      getItem: storage.getItem.bind(storage),
      removeItem: storage.removeItem.bind(storage),
      setItem() {
        throw Error("quota");
      },
    });
    try {
      await act(async () => editor.result.current.form.setValue("body", "Unsaved AB"));
      const snapshot = editor.result.current.draft.prepare();
      restore();
      const other = renderHook(() => useEditor());
      act(() => other.result.current.form.setValue("body", "Newer C elsewhere"));
      const newer = sessionStorage.getItem(snapshot.key!);
      act(() =>
        action === "complete"
          ? editor.result.current.draft.complete(snapshot)
          : editor.result.current.draft.discard(),
      );
      expect(sessionStorage.getItem(snapshot.key!)).toBe(newer);
      expect(other.result.current.form.getValues("body")).toBe("Newer C elsewhere");
    } finally {
      restore();
    }
  },
);

it("keeps a newer saved version of the same words after an unsaved submission", async () => {
  const editor = renderHook(() => useEditor());
  const storage = window.sessionStorage;
  const restore = swapProperty(window, "sessionStorage", {
    getItem: storage.getItem.bind(storage),
    removeItem: storage.removeItem.bind(storage),
    setItem() {
      throw Error("quota");
    },
  });
  try {
    await act(async () => editor.result.current.form.setValue("body", "Same words"));
    const snapshot = editor.result.current.draft.prepare();
    restore();
    act(() => editor.result.current.form.setValue("body", "Different words"));
    act(() => editor.result.current.form.setValue("body", "Same words"));
    const newer = sessionStorage.getItem(snapshot.key!);
    act(() => expect(editor.result.current.draft.complete(snapshot)).toBe(false));
    expect(editor.result.current.form.getValues("body")).toBe("Same words");
    expect(sessionStorage.getItem(snapshot.key!)).toBe(newer);
  } finally {
    restore();
  }
});
