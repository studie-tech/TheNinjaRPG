import { afterEach, expect, it, vi } from "bun:test";
import * as clerk from "@clerk/nextjs";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { atom, useAtom } from "jotai";
import * as navigation from "next/navigation";
import { StrictMode, useState } from "react";
import { ActiveSessionBoundary } from "@/layout/ActiveSessionBoundary";

const battle = atom("empty");
let client: QueryClient;
const Probe = () => {
  const [value, setValue] = useAtom(battle);
  const [queryClient] = useState(() => new QueryClient());
  client = queryClient;
  return <button onClick={() => setValue("account battle")}>{value}</button>;
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("preserves hydration state, then resets the query client and atoms on account switches and sign-out", () => {
  vi.spyOn(navigation, "useRouter").mockReturnValue({
    push: vi.fn(),
    replace: vi.fn(),
  } as never);
  let auth = {
    isLoaded: false,
    session: undefined as { id: string } | null | undefined,
  };
  vi.spyOn(clerk, "useSession").mockImplementation(
    () => auth as ReturnType<typeof clerk.useSession>,
  );
  const view = render(
    <StrictMode>
      <ActiveSessionBoundary>
        <Probe />
      </ActiveSessionBoundary>
    </StrictMode>,
  );
  const initialClient = client!;
  act(() => view.getByRole("button").click());
  expect(view.getByRole("button").textContent).toBe("account battle");
  auth = { isLoaded: true, session: { id: "a" } };
  view.rerender(
    <StrictMode>
      <ActiveSessionBoundary>
        <Probe />
      </ActiveSessionBoundary>
    </StrictMode>,
  );
  expect(client!).toBe(initialClient);
  expect(view.getByRole("button").textContent).toBe("account battle");
  for (const session of [{ id: "b" }, { id: "a" }, null]) {
    const previous = client!;
    auth = { isLoaded: true, session };
    view.rerender(
      <StrictMode>
        <ActiveSessionBoundary>
          <Probe />
        </ActiveSessionBoundary>
      </StrictMode>,
    );
    expect(client!).not.toBe(previous);
    expect(view.getByRole("button").textContent).toBe("empty");
    act(() => view.getByRole("button").click());
  }
});

it("clears persisted writing on confirmed account switches and sign-out while allowing same-session recovery", () => {
  sessionStorage.clear();
  vi.spyOn(navigation, "useRouter").mockReturnValue({
    push: vi.fn(),
    replace: vi.fn(),
  } as never);
  let auth = {
    isLoaded: true,
    session: { id: "draft-session-a" } as { id: string } | null,
  };
  vi.spyOn(clerk, "useSession").mockImplementation(
    () => auth as ReturnType<typeof clerk.useSession>,
  );
  const view = render(
    <ActiveSessionBoundary>
      <Probe />
    </ActiveSessionBoundary>,
  );
  const draftKey = "player-draft:v1:test-fixture";
  sessionStorage.setItem(draftKey, "private writing");
  view.rerender(
    <ActiveSessionBoundary>
      <Probe />
    </ActiveSessionBoundary>,
  );
  expect(sessionStorage.getItem(draftKey)).toBe("private writing");
  auth = { isLoaded: true, session: { id: "draft-session-b" } };
  view.rerender(
    <ActiveSessionBoundary>
      <Probe />
    </ActiveSessionBoundary>,
  );
  expect(sessionStorage.getItem(draftKey)).toBeNull();
  sessionStorage.setItem(draftKey, "other private writing");
  auth = { isLoaded: true, session: null };
  view.rerender(
    <ActiveSessionBoundary>
      <Probe />
    </ActiveSessionBoundary>,
  );
  expect(sessionStorage.getItem(draftKey)).toBeNull();
  sessionStorage.clear();
});
