import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { onlineManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import type { ComponentProps } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import { getActivatedPetUpdate, getFedPetUpdate } from "@/deltas/pets";
import { PET_NAME_MAX_LENGTH } from "@/drizzle/constants";
import { HomePetCard } from "@/layout/HomePetCard";
import * as Image from "@/layout/Image";
import * as toast from "@/libs/toast";
import { petSpeciesFixture } from "../libs/pets/helpers/species";
import { deferred } from "../setup/deferred";
import { passTime, stopClocks, waitOutSecondPress } from "../setup/secondPress";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

type PetView = RouterOutputs["pets"]["getPet"];
type CardProps = ComponentProps<typeof HomePetCard>;

const petOf = (id: string, name: string) => ({
  id,
  name,
  rank: 1,
  revision: 0,
  storedExperience: 0,
  species: petSpeciesFixture({ name: "Fox" }),
});
const miso = petOf("miso", "Miso");
const pippin = petOf("pippin", "Pippin");
const rice = {
  id: "meal",
  name: "Rice",
  quantity: 2,
  rarity: "COMMON",
  experience: 500,
};

let data: PetView;
let getPet: ReturnType<typeof vi.fn>;
let feed: ReturnType<typeof vi.fn>;
let activate: ReturnType<typeof vi.fn>;
let queryClient: QueryClient;
let timeDiff: number;
let on: Pick<
  CardProps,
  "onCall" | "onStroke" | "onFed" | "onKitchen" | "onProfile" | "onClose"
>;

beforeEach(() => {
  timeDiff = 0;
  data = {
    pet: miso,
    pets: [miso, pippin],
    activePetId: "pippin",
    canFeed: true,
    feedAvailableAt: null,
    feedMeals: [rice],
    unusedExperience: 0,
  } as unknown as PetView;
  getPet = vi.fn(() => data);
  feed = vi.fn();
  activate = vi.fn();
  on = {
    onCall: vi.fn(),
    onStroke: vi.fn(),
    onFed: vi.fn(),
    onKitchen: vi.fn(),
    onProfile: vi.fn(),
    onClose: vi.fn(),
  };
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(
    getQueryKey(testApi.pets.getCollection, undefined, "query"),
    {
      pets: [miso, pippin],
      activePetId: "pippin",
    },
  );
  Object.assign(vi.spyOn(client, "api" as never), {
    pets: testApi.pets,
    item: testApi.item,
    profile: testApi.profile,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue(() => ({ data: { userId: "owner" }, timeDiff }) as never);
  vi.spyOn(Image, "default").mockImplementation(({ alt }) => <img alt={alt} />);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Like the page, the card's owner takes who is active from the shared collection. */
const Card = ({ isAsleep, name }: { isAsleep: boolean; name: string }) => {
  const { data: collection } = testApi.pets.getCollection.useQuery();
  return (
    <HomePetCard
      pet={{
        id: "miso",
        name,
        image: "/miso.webp",
        facing: "left",
        isActive: collection?.activePetId === "miso",
      }}
      isAsleep={isAsleep}
      {...on}
    />
  );
};

const mount = (name = "Miso") => {
  const trpcClient = fakeTrpcClient((path, input) => {
    if (path === "pets.getPet") return getPet(input);
    if (path === "pets.getCollection")
      return { pets: data.pets, activePetId: data.activePetId };
    if (path === "pets.feedPet") return feed(input);
    if (path === "pets.activatePet") return activate(input);
    throw new Error(`Unexpected procedure ${path}`);
  });
  const card = (isAsleep = false) => (
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <Card isAsleep={isAsleep} name={name} />
    </TrpcTestProviders>
  );
  const view = render(card());
  const button = (name: string | RegExp) =>
    view.getByRole("button", { name }) as HTMLButtonElement;
  return {
    view,
    button,
    /** Press as a player does: the page has settled before the next press. */
    press: async (name: string | RegExp) => {
      await act(async () => {
        fireEvent.click(button(name));
      });
    },
    /** The same once what the press before did has stood for a while. */
    pressAfterPause: async (name: string | RegExp) => {
      waitOutSecondPress();
      await act(async () => {
        fireEvent.click(button(name));
      });
    },
    setAsleep: (isAsleep: boolean) => view.rerender(card(isAsleep)),
  };
};
const mountHungry = async () => {
  const card = mount();
  await card.view.findByText("Hungry");
  return card;
};
const RICE = /Rice/;

it("breaks a name of full length without a space, over two lines at most", async () => {
  getPet.mockImplementation(() => {
    throw new TRPCClientError("down");
  });
  const name = "W".repeat(PET_NAME_MAX_LENGTH);
  const { view } = mount(name);
  // There is no layout here; the card passes on to all its text that words can be broken.
  expect(view.getByRole("region", { name }).className).toContain("break-words");
  expect(view.getByRole("heading", { name }).className).toContain("line-clamp-2");
  expect((await view.findByRole("alert")).textContent).toContain(name);
});

it("feeds a carried meal and shows the pet full from the answer alone", async () => {
  const inventoryKey = getQueryKey(testApi.item.getUserItems, undefined, "query");
  queryClient.setQueryData(inventoryKey, [{ id: "meal", itemId: "rice", quantity: 2 }]);
  feed.mockImplementation(() => ({
    success: true,
    message: "Miso enjoyed its meal.",
    inventoryChanges: [{ id: "meal", itemId: "rice", beforeQuantity: 2, quantity: 1 }],
    petUpdate: getFedPetUpdate({
      pet: miso,
      isActive: false,
      experience: 500,
      now: new Date(),
    }),
  }));
  const { view, button, press } = await mountHungry();
  await press("Feed");
  expect(button(RICE).textContent).toContain("Rice ×2");
  expect(button(RICE).textContent).toContain("+500 XP");
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  getPet.mockClear();
  await press(RICE);
  expect(await view.findByText(/^Full, hungry in/)).toBeTruthy();
  expect(feed.mock.calls).toEqual([
    [{ petId: "miso", userItemId: "meal", expectedQuantity: 2 }],
  ]);
  expect(on.onFed).toHaveBeenCalledTimes(1);
  expect(view.queryByText("Hungry")).toBeNull();
  expect(view.queryByRole("button", { name: RICE })).toBeNull();
  expect(button("Feed").disabled).toBe(true);
  expect(getPet).not.toHaveBeenCalled();
  expect(queryClient.getQueryData<unknown>(inventoryKey)).toEqual([
    { id: "meal", itemId: "rice", quantity: 1 },
  ]);
});

it("keeps the focus in the card and says so when a pet has eaten", async () => {
  feed.mockImplementation(() => ({
    success: true,
    message: "Miso enjoyed its meal.",
    inventoryChanges: [],
    petUpdate: getFedPetUpdate({
      pet: miso,
      isActive: false,
      experience: 500,
      now: new Date(),
    }),
  }));
  const { view, button, press } = await mountHungry();
  // The region is there before the news, or screen readers would miss it.
  const status = view.getByRole("status");
  expect(status.textContent).toBe("");
  await press("Feed");
  button(RICE).focus();
  await press(RICE);
  await waitFor(() => expect(status.textContent).toBe("Miso has eaten."));
  expect(view.queryByRole("button", { name: RICE })).toBeNull();
  expect(document.activeElement).toBe(view.getByRole("region", { name: "Miso" }));
});

it("sends one meal however often it is pressed", async () => {
  const { promise, resolve } = deferred<object>();
  feed.mockImplementation(() => promise);
  const { button, press } = await mountHungry();
  await press("Feed");
  await press(RICE);
  await waitFor(() => expect(button(RICE).disabled).toBe(true));
  expect(button("Feed").disabled).toBe(true);
  expect(button("Take along").disabled).toBe(true);
  await press(RICE);
  expect(feed).toHaveBeenCalledTimes(1);
  await act(async () => resolve({ success: false, message: "Not now." }));
  await waitFor(() => expect(button(RICE).disabled).toBe(false));
});

it.each(["refused", "failed"])(
  "says why a meal %s and offers what is left",
  async (outcome) => {
    const reason = "Your meal stack changed. Refresh and try again.";
    feed.mockImplementation(() => {
      data = { ...data, feedMeals: [{ ...data.feedMeals[0]!, quantity: 1 }] };
      if (outcome === "failed")
        throw new TRPCClientError(reason, {
          result: {
            error: { message: reason, data: { code: "BAD_REQUEST" } },
          } as never,
        });
      return { success: false, message: reason };
    });
    const { view, button, press } = await mountHungry();
    await press("Feed");
    await press(RICE);
    expect((await view.findByRole("alert")).textContent).toContain(reason);
    expect(view.getByText("Hungry")).toBeTruthy();
    expect(on.onFed).not.toHaveBeenCalled();
    // The stack is read again, so the next try names what is really there.
    await waitFor(() => expect(button(RICE).textContent).toContain("Rice ×1"));
    await press(RICE);
    await waitFor(() =>
      expect(feed.mock.calls[1]).toEqual([
        { petId: "miso", userItemId: "meal", expectedQuantity: 1 },
      ]),
    );
  },
);

it("offers cooking without a meal and finds one cooked since", async () => {
  data = { ...data, feedMeals: [] };
  const { view, button, press, pressAfterPause } = await mountHungry();
  await press("Feed");
  expect(view.getByText("You carry no meal.")).toBeTruthy();
  await press("Cook one");
  // The kitchen gives the focus back to what it got; "Cook one" is gone by then.
  const feedButton = button("Feed");
  expect((on.onKitchen as ReturnType<typeof vi.fn>).mock.calls).toEqual([[feedButton]]);
  data = { ...data, feedMeals: [rice] as PetView["feedMeals"] };
  // Closed and opened again, each by a press of its own.
  for (const isOpen of [false, true]) {
    await pressAfterPause("Feed");
    expect(button("Feed").getAttribute("aria-pressed")).toBe(String(isOpen));
  }
  await waitFor(() => expect(button(RICE).disabled).toBe(false));
  expect(view.queryByText("You carry no meal.")).toBeNull();
});

it("takes a double press on Feed as one, to open the meals and to close them", async () => {
  stopClocks();
  // The card has only just opened, and the first press in it counts.
  const { view, press } = await mountHungry();
  const isOpen = () => !!view.queryByRole("button", { name: RICE });
  for (const opens of [true, false]) {
    await press("Feed");
    expect(isOpen()).toBe(opens);
    passTime(200);
    await press("Feed");
    expect(isOpen()).toBe(opens);
    passTime(301);
  }
});

it("offers no meal to a pet that cannot eat now and reads it again when its owner wakes", async () => {
  data = { ...data, canFeed: false };
  const { view, button, press, setAsleep } = await mountHungry();
  setAsleep(true);
  await press("Feed");
  expect(button(RICE).disabled).toBe(true);
  expect(view.getByText(/Miso cannot eat right now/)).toBeTruthy();
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  data = { ...data, canFeed: true };
  setAsleep(false);
  await waitFor(() => expect(button(RICE).disabled).toBe(false));
  expect(view.queryByText(/cannot eat right now/)).toBeNull();
});

it("keeps a full pet from eating until it is hungry by the server's clock", async () => {
  const start = Date.parse("2026-12-30T12:00:00Z");
  vi.useFakeTimers({ now: start });
  // This browser's clock runs five seconds ahead of the server's, so two seconds are left.
  timeDiff = 5000;
  const hungryAt = start + 2000;
  data = { ...data, canFeed: false, feedAvailableAt: new Date(hungryAt - timeDiff) };
  const { view, button, setAsleep } = mount();
  /** Bun lets a millisecond pass even when advancing by zero, which publishes the answers. */
  const advanceTo = async (time: number) => {
    await act(async () => {
      vi.advanceTimersByTime(time - Date.now() - 1);
    });
    await act(async () => {
      vi.advanceTimersByTime(0);
    });
  };
  await advanceTo(start + 10);
  expect(view.getByText(/^Full, hungry in/).textContent).toBe("Full, hungry in 2s");
  expect(getPet).toHaveBeenCalledTimes(1);
  data = { ...data, canFeed: true, feedAvailableAt: null };
  await advanceTo(hungryAt - 1);
  setAsleep(false);
  expect(view.getByText(/^Full, hungry in/)).toBeTruthy();
  expect(button("Feed").disabled).toBe(true);
  expect(getPet).toHaveBeenCalledTimes(1);
  // The countdown beats every half second and reads the pet again when it is over.
  await advanceTo(hungryAt + 500);
  await advanceTo(hungryAt + 510);
  expect(getPet).toHaveBeenCalledTimes(2);
  expect(view.getByText("Hungry")).toBeTruthy();
  expect(button("Feed").disabled).toBe(false);
});

it("takes a pet along once, calls it over and shows it as with you", async () => {
  const { promise, resolve } = deferred<object>();
  activate.mockImplementation(() => promise);
  const { view, press } = await mountHungry();
  expect(view.queryByText("With you")).toBeNull();
  await press("Take along");
  const waiting = (await view.findByRole("button", {
    name: "Please wait…",
  })) as HTMLButtonElement;
  expect(waiting.disabled).toBe(true);
  await press("Please wait…");
  expect(on.onCall).not.toHaveBeenCalled();
  await act(async () =>
    resolve({
      success: true,
      message: "Miso is now your active companion.",
      petUpdate: getActivatedPetUpdate({
        pet: miso,
        previous: pippin,
        ownerPetExperience: 0,
        now: new Date(),
      }),
    }),
  );
  expect(await view.findByText("With you")).toBeTruthy();
  expect(view.getByRole("status").textContent).toBe("Miso is with you now.");
  expect(document.activeElement).toBe(view.getByRole("region", { name: "Miso" }));
  expect(view.queryByRole("button", { name: "Take along" })).toBeNull();
  expect(activate.mock.calls).toEqual([[{ petId: "miso" }]]);
  expect(on.onCall).toHaveBeenCalledTimes(1);
});

it("says why a pet cannot come along and leaves it at home", async () => {
  const reason = "Your rank does not support this companion rank.";
  activate.mockImplementation(() => ({ success: false, message: reason }));
  const { view, button, press } = await mountHungry();
  await press("Take along");
  expect((await view.findByRole("alert")).textContent).toContain(reason);
  await waitFor(() => expect(button("Take along").disabled).toBe(false));
  expect(view.queryByText("With you")).toBeNull();
  expect(on.onCall).not.toHaveBeenCalled();
});

it("calls, strokes, opens the pet's page and closes, each by its own button", async () => {
  const { button, press, setAsleep } = await mountHungry();
  const calls = () =>
    Object.entries(on).flatMap(([name, handler]) =>
      (handler as ReturnType<typeof vi.fn>).mock.calls.map(() => name),
    );
  for (const [name, handler] of [
    ["Call", "onCall"],
    ["Pet", "onStroke"],
    ["Train and more", "onProfile"],
    ["Close Miso", "onClose"],
  ] as const) {
    await press(name);
    expect(calls()).toEqual([handler]);
    (on[handler] as ReturnType<typeof vi.fn>).mockClear();
  }
  // Nobody gets up in their sleep to stroke a pet.
  setAsleep(true);
  expect(button("Pet").disabled).toBe(true);
  expect(button("Call").disabled).toBe(false);
});

it("names what the pet is, and lets a failed read be tried again", async () => {
  const fail = () => {
    throw new Error("offline");
  };
  getPet.mockImplementationOnce(fail).mockImplementationOnce(fail);
  const { view, button, press } = mount();
  expect((await view.findByRole("alert")).textContent).toContain(
    "Miso could not be loaded.",
  );
  expect(button("Feed").disabled).toBe(true);
  for (let tries = 0; tries < 2; tries++) {
    const retry = await view.findByRole("button", { name: "Try again" });
    // The button leaves while the pet is read, so the card keeps the focus.
    retry.focus();
    await press("Try again");
    expect(document.activeElement).toBe(view.getByRole("region", { name: "Miso" }));
  }
  expect(await view.findByText("Hungry")).toBeTruthy();
  expect(view.getByText(/Fox$/)).toBeTruthy();
  expect(view.queryByRole("alert")).toBeNull();
});

it.each([
  {
    action: "Feed",
    lost: "The connection was lost. If Miso is still hungry, try again.",
  },
  {
    action: "Take along",
    lost: "The connection was lost. If Miso is not with you yet, try again.",
  },
])("explains a lost answer to $action in plain words", async ({ action, lost }) => {
  const fail = () => {
    throw new TypeError("Failed to fetch");
  };
  feed.mockImplementation(fail);
  activate.mockImplementation(fail);
  const { view, press } = await mountHungry();
  await press(action);
  if (action === "Feed") await press(RICE);
  expect((await view.findByRole("alert")).textContent?.trim()).toBe(lost);
  expect(toast.showMutationToast).not.toHaveBeenCalled();
});

it.each([
  { action: "Feed", lost: /If Miso is still hungry, try again/ },
  { action: "Take along", lost: /If Miso is not with you yet, try again/ },
])(
  "fails at once for $action without a connection, and does nothing by itself later",
  async ({ action, lost }) => {
    const fail = () => {
      throw new TypeError("Failed to fetch");
    };
    feed.mockImplementation(fail);
    activate.mockImplementation(fail);
    const { view, button, press } = await mountHungry();
    if (action === "Feed") await press("Feed");
    onlineManager.setOnline(false);
    await press(action === "Feed" ? RICE : action);
    expect((await view.findByRole("alert")).textContent).toMatch(lost);
    await waitFor(() => expect(button("Take along").disabled).toBe(false));
    expect(button("Feed").disabled).toBe(false);
    const sent = () => feed.mock.calls.length + activate.mock.calls.length;
    expect(sent()).toBe(1);
    view.unmount();
    await act(async () => {
      onlineManager.setOnline(true);
      await queryClient.resumePausedMutations();
    });
    expect(sent()).toBe(1);
  },
);

it("reads the backpack again when the answer to a meal got lost", async () => {
  const queryKey = getQueryKey(testApi.item.getUserItems, undefined, "query");
  queryClient.setQueryData(queryKey, [{ id: "meal", itemId: "rice", quantity: 2 }]);
  const eaten = [{ id: "meal", itemId: "rice", quantity: 1 }];
  const readInventory = vi.fn(() => eaten);
  // The same backpack, open elsewhere on the page.
  const close = new QueryObserver(queryClient, {
    queryKey,
    queryFn: readInventory,
  }).subscribe(() => {});
  feed.mockImplementation(() => {
    throw new TypeError("Failed to fetch");
  });
  const { press } = await mountHungry();
  await press("Feed");
  expect(readInventory).not.toHaveBeenCalled();
  await press(RICE);
  await waitFor(() =>
    expect(queryClient.getQueryData<unknown>(queryKey)).toEqual(eaten),
  );
  close();
});

const LOST = "The connection was lost. If Miso is still hungry, try again.";
const serverError = (message: string, code: string) =>
  new TRPCClientError(message, {
    result: { error: { message, data: { code } } } as never,
  });
/** A failed request whose stack names nothing but the page's own files. */
const bundledFailure = () => {
  const cause = new TypeError("Failed to fetch");
  cause.stack = "TypeError: Failed to fetch\n    at https://x.test/_next/static/a.js";
  return cause;
};
it.each([
  { name: "refused", error: null, text: "Not now." },
  { name: "lost", error: () => new TRPCClientError("Failed to fetch"), text: LOST },
  { name: "lost in a bundled file", error: bundledFailure, text: LOST },
  {
    name: "sent too often",
    error: () => serverError("You are too fast.", "TOO_MANY_REQUESTS"),
    text: "You are too fast.",
  },
  {
    name: "answered with an error",
    error: () => serverError("Something broke.", "INTERNAL_SERVER_ERROR"),
    text: "Something broke.",
  },
])(
  "says once in a toast that a meal was $name when the card is closed",
  async (outcome) => {
    const { promise, resolve } = deferred<void>();
    feed.mockImplementation(async () => {
      await promise;
      if (outcome.error) throw outcome.error();
      return { success: false, message: outcome.text };
    });
    const { view, press } = await mountHungry();
    await press("Feed");
    await press(RICE);
    view.unmount();
    await act(async () => resolve());
    await waitFor(() =>
      expect(toast.showMutationToast).toHaveBeenCalledWith({
        success: false,
        message: outcome.text,
      }),
    );
    const { calls } = vi.spyOn(toast, "showMutationToast").mock;
    expect(calls.filter(([, options]) => !options?.hideError)).toHaveLength(1);
  },
);

it("closes on Escape, but leaves the key to an open menu", async () => {
  await mountHungry();
  const menu = document.body.appendChild(document.createElement("div"));
  menu.setAttribute("role", "menu");
  menu.dataset.state = "open";
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(on.onClose).not.toHaveBeenCalled();
  menu.remove();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(on.onClose).toHaveBeenCalledTimes(1);
});
