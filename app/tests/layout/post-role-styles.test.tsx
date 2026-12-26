import { afterEach, describe, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import {
  type FederalStatus,
  FederalStatuses,
  type UserRole,
  UserRoles,
} from "@/drizzle/constants";
import * as Avatar from "@/layout/Avatar";
import Post, { getPostUserClasses, type PostProps } from "@/layout/Post";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const poster = (
  role: UserRole,
  federalStatus: FederalStatus = "NONE",
): NonNullable<PostProps["user"]> => ({
  userId: "poster",
  username: "Poster",
  avatar: null,
  level: 50,
  rank: "JONIN",
  isElder: false,
  isOutlaw: false,
  role,
  federalStatus,
});

const sky =
  "bg-linear-to-r from-sky-500 via-sky-300 to-sky-500 bg-clip-text text-transparent font-black";
const silver =
  "bg-linear-to-r from-gray-500 via-gray-400 to-gray-500 bg-clip-text text-transparent font-black";
const gold =
  "bg-linear-to-r from-amber-600 via-amber-400 to-amber-600 bg-clip-text text-transparent font-black";
const diamond =
  "bg-linear-to-r from-cyan-500 via-violet-300 to-cyan-500 bg-clip-text text-transparent font-black";
const federalName: Record<FederalStatus, string> = {
  NONE: "text-popover-foreground",
  NORMAL: sky,
  SILVER: silver,
  GOLD: gold,
  DIAMOND: diamond,
};
const gradient = (from: string, via: string) =>
  `bg-linear-to-r from-${from} via-${via} to-${from} bg-clip-text text-transparent`;
const roleStyles: Record<
  Exclude<UserRole, "USER">,
  { name: string; badge: string; darkText: boolean }
> = {
  OWNER: { name: gradient("red-500", "red-400"), badge: "bg-red-400", darkText: false },
  "CODING-ADMIN": {
    name: gradient("red-500", "red-400"),
    badge: "bg-red-400",
    darkText: false,
  },
  "CONTENT-ADMIN": {
    name: gradient("purple-500", "purple-400"),
    badge: "bg-purple-400",
    darkText: false,
  },
  "EVENT-ADMIN": {
    name: gradient("rose-500", "rose-300"),
    badge: "bg-rose-300",
    darkText: true,
  },
  "MODERATOR-ADMIN": {
    name: gradient("red-500", "red-400"),
    badge: "bg-red-400",
    darkText: false,
  },
  HEAD_MODERATOR: {
    name: gradient("emerald-700", "emerald-500"),
    badge: "bg-emerald-700",
    darkText: false,
  },
  MODERATOR: {
    name: gradient("green-800", "green-500"),
    badge: "bg-green-500",
    darkText: true,
  },
  JR_MODERATOR: {
    name: gradient("green-800", "green-500"),
    badge: "bg-green-500",
    darkText: true,
  },
  HEAD_CONTENT: {
    name: gradient("sky-600", "sky-500"),
    badge: "bg-sky-600",
    darkText: true,
  },
  HEAD_BALANCE: {
    name: gradient("sky-600", "sky-500"),
    badge: "bg-sky-600",
    darkText: true,
  },
  CONTENT: {
    name: gradient("purple-500", "purple-400"),
    badge: "bg-purple-400",
    darkText: false,
  },
  BALANCE: {
    name: gradient("purple-500", "purple-400"),
    badge: "bg-purple-400",
    darkText: false,
  },
  JR_CONTENT: {
    name: gradient("purple-400", "purple-300"),
    badge: "bg-purple-200",
    darkText: true,
  },
  JR_EVENT: {
    name: gradient("orange-400", "orange-300"),
    badge: "bg-orange-200",
    darkText: true,
  },
  HEAD_EVENT: {
    name: gradient("pink-600", "pink-500"),
    badge: "bg-pink-600",
    darkText: true,
  },
  EVENT: {
    name: gradient("orange-600", "orange-500"),
    badge: "bg-orange-500",
    darkText: false,
  },
  CODER: {
    name: gradient("pink-500", "pink-300"),
    badge: "bg-pink-300",
    darkText: true,
  },
};

describe("post username and role styling", () => {
  it("gives every role a name and badge style that overrides the federal style", () => {
    for (const role of UserRoles) {
      for (const federalStatus of FederalStatuses) {
        const expected = role === "USER" ? undefined : roleStyles[role];
        expect(getPostUserClasses(poster(role, federalStatus))).toEqual(
          expect.objectContaining({
            userColor: expected?.name ?? federalName[federalStatus],
            userRole: expected?.badge ?? "bg-slate-300",
            titleColor: "bg-gray-500 text-white",
          }),
        );
      }
    }
  });

  it("uses the default classes without a poster", () => {
    expect(getPostUserClasses(undefined)).toEqual(
      expect.objectContaining({
        userColor: "text-popover-foreground",
        userRole: "bg-slate-300",
        titleColor: "bg-gray-500 text-white",
      }),
    );
  });

  it("renders the role badge with dark text on light role colours only", () => {
    vi.spyOn(Avatar, "default").mockImplementation(() => null);
    for (const role of UserRoles) {
      const view = render(<Post user={poster(role, "GOLD")}>Body</Post>);
      const badge = view.queryByText(
        role === "JR_CONTENT"
          ? "Junior Content"
          : role === "JR_EVENT"
            ? "Junior Event"
            : role.charAt(0) + role.slice(1).toLowerCase(),
      );
      if (role === "USER") {
        expect(badge).toBeNull();
      } else {
        const style = roleStyles[role];
        expect(badge?.className).toBe(
          `${style.badge} rounded-md p-1 ${style.darkText ? "text-black" : ""}`,
        );
        expect(view.getByText("Poster").className).toBe(
          `${style.name} font-bold wrap-anywhere`,
        );
      }
      cleanup();
    }
  });

  it("centres the content column unless a footer is pinned below it", () => {
    vi.spyOn(Avatar, "default").mockImplementation(() => null);
    const plain = render(<Post user={poster("USER")}>Body</Post>).getByText("Body");
    expect(plain.className).toBe(
      "relative basis-3/4 font-normal break-words [&_pre]:overflow-x-auto",
    );
    expect(plain.parentElement?.className).toBe("flex flex-col h-full justify-center");
    expect(plain.parentElement?.parentElement?.className).toBe(
      "min-w-0 grow basis-1/2",
    );
    cleanup();
    const pinned = render(
      <Post user={poster("USER")} footer="Footer">
        Body
      </Post>,
    );
    const body = pinned.getByText("Body");
    expect(body.parentElement?.className).toBe("flex flex-col");
    expect(body.parentElement?.parentElement?.className).toBe(
      "min-w-0 grow basis-1/2 flex flex-col",
    );
    expect(pinned.getByText("Footer").className).toBe("mt-auto pt-2");
    cleanup();
  });

  it("labels a village leader as Kage or Daimyo", () => {
    vi.spyOn(Avatar, "default").mockImplementation(() => null);
    const leader = { ...poster("USER"), villageKageId: "poster" };
    const kage = render(<Post user={leader}>Body</Post>);
    expect(kage.getByText("Kage").className).toBe(
      "rounded-md bg-slate-300 p-1 text-black",
    );
    expect(kage.queryByText("Daimyo")).toBeNull();
    cleanup();
    const daimyo = render(<Post user={{ ...leader, isOutlaw: true }}>Body</Post>);
    expect(daimyo.getByText("Daimyo").className).toBe(
      "rounded-md bg-slate-300 p-1 text-black",
    );
    expect(daimyo.queryByText("Kage")).toBeNull();
  });

  it("lays the badges out in a wrapping flex row so wrapped pills cannot overlap", () => {
    vi.spyOn(Avatar, "default").mockImplementation(() => null);
    const view = render(
      <Post
        user={{
          ...poster("MODERATOR"),
          displayTitle: "Shadow Monarch",
          villageKageId: "poster",
          villageName: "Tsukimori",
          villageHexColor: "#b91c1c",
        }}
      >
        Body
      </Post>,
    );
    const badges = [
      "Lvl. 50",
      "Jonin",
      "Shadow Monarch",
      "Kage",
      "Moderator",
      "Tsukimori",
    ].map((text) => view.getByText(text));
    const row = view.getByText("Lvl. 50").parentElement;
    expect(row?.className).toBe("flex flex-wrap gap-2 pt-1 pb-4 text-xs");
    for (const badge of badges) expect(badge.parentElement).toBe(row);
  });

  it("keeps the options beside the header so the header wraps before reaching them", () => {
    vi.spyOn(Avatar, "default").mockImplementation(() => null);
    const options = <button type="button">Actions</button>;
    const user = { ...poster("USER"), displayTitle: "Shadow Monarch of the Mist" };

    const comment = render(
      <Post user={user} options={options}>
        Body
      </Post>,
    );
    const userOptions = comment.getByText("Actions").parentElement;
    const userHeader = comment.getByText("Poster").parentElement;
    expect(userOptions?.className).toBe("mr-2 shrink-0");
    expect(userHeader?.className).toBe("min-w-0 flex-1");
    expect(
      comment.getByText("Shadow Monarch of the Mist").parentElement?.parentElement,
    ).toBe(userHeader);
    expect(userOptions?.parentElement).toBe(userHeader?.parentElement);
    expect(userOptions?.parentElement?.className).toBe(
      "flex basis-1/4 items-start gap-2",
    );
    cleanup();

    const ticket = render(
      <Post user={user} title="Ticket" options={options}>
        Body
      </Post>,
    );
    const titleOptions = ticket.getByText("Actions").parentElement;
    const title = ticket.getByText("Ticket");
    expect(title.className).toBe(
      "min-w-0 flex-1 text-2xl font-bold tracking-tight wrap-anywhere",
    );
    expect(titleOptions?.className).toBe("mr-2 shrink-0");
    expect(titleOptions?.parentElement).toBe(title.parentElement);
    expect(ticket.getAllByText("Actions")).toHaveLength(1);
    // The column may shrink below a long title word, so the word breaks instead of
    // squeezing the avatar or pushing the options out of the card.
    expect(
      title.parentElement?.parentElement?.parentElement?.className.split(" "),
    ).toContain("min-w-0");
    cleanup();

    const quest = render(<Post options={options}>Body</Post>);
    expect(quest.getByText("Actions").parentElement?.className).toBe(
      "absolute top-3 right-3",
    );
  });
});
