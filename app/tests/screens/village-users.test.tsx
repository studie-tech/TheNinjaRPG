import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import * as villageKick from "@/hooks/useVillageKick";
import * as Avatar from "@/layout/Avatar";
import * as ContentBox from "@/layout/ContentBox";
import * as pagination from "@/libs/pagination";
import { VillageUsersScreen } from "@/screens/users/village/VillageUsersScreen";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

const member = (username: string) => ({
  userId: username.toLowerCase(),
  username,
  avatar: null,
  level: 10,
  rank: "GENIN",
  isOutlaw: false,
  village: { name: "Home" },
  updatedAt: new Date(),
});
let members = [member("Alice"), member("Bob")];
const mutate = vi.fn();

beforeEach(() => {
  installBrowserGlobals();
  members = [member("Alice"), member("Bob")];
  mutate.mockClear();
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: {
      getPublicUsers: {
        useInfiniteQuery: () => ({
          data: { pages: [{ data: members }] },
          hasNextPage: false,
          fetchNextPage: vi.fn(),
        }),
      },
    },
  });
  vi.spyOn(villageKick, "useVillageKick").mockReturnValue({
    canKick: true,
    actorId: "kage",
    coolingDown: false,
    isPending: false,
    mutate,
  } as never);
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => {});
  vi.spyOn(Avatar, "default").mockReturnValue(null);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

it("never transfers an open expulsion and its reason to a reordered member", () => {
  const screen = () => <VillageUsersScreen params={{ villageid: "home" }} />;
  const view = render(screen());
  const expel = (username: string) =>
    within(view.getByText(username).closest("tr")!).getByRole("button", {
      name: "Expel",
    });
  fireEvent.click(expel("Alice"));
  fireEvent.change(view.getByRole("textbox"), {
    target: { value: "Repeated attacks against village members." },
  });
  expect(view.getByRole("dialog", { name: "Expel Alice" })).toBeDefined();

  members = [members[1]!, members[0]!];
  view.rerender(screen());
  expect(view.queryByRole("dialog") === null).toBe(true);
  expect(mutate).not.toHaveBeenCalled();

  fireEvent.click(expel("Bob"));
  expect(view.getByRole("dialog", { name: "Expel Bob" })).toBeDefined();
  expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
  expect(
    view.getByRole("button", { name: "Expel player" }).hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.change(view.getByRole("textbox"), {
    target: { value: "Repeated threats against village members." },
  });
  fireEvent.click(view.getByRole("button", { name: "Expel player" }));
  expect(mutate).toHaveBeenCalledWith(
    { userId: "bob", reason: "Repeated threats against village members." },
    expect.any(Object),
  );
});
