import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import type { RenderResult } from "@testing-library/react";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import { observable } from "@trpc/server/observable";
import type { RouterInputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import { TUTORIAL_STARTER_QUEST_ID } from "@/drizzle/constants";
import * as storyOffer from "@/hooks/useStoryOffer";
import * as Confirm from "@/layout/Confirm";
import * as ContentBox from "@/layout/ContentBox";
import * as Image from "@/layout/Image";
import * as Link from "@/layout/Link";
import { PetAcquisition } from "@/layout/PetAcquisition";
import { getDailyPetOptions } from "@/libs/pets/catalogue";
import * as toast from "@/libs/toast";
import { STARTER_QUEST_OBJECTIVES, TUTORIAL_WAKE_SECTOR } from "@/libs/tutorial";
import * as UserContext from "@/utils/UserContext";
import { petGenerationStatus } from "../libs/pets/helpers/generation";
import { initialPetSpecies } from "../libs/pets/helpers/species";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

const dayKey = "2026-10-16";
const options = getDailyPetOptions("owner", "NONE", initialPetSpecies, dayKey);
let owner: { status: string; reputationPoints: number; seichiSilver: number };

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  owner = { status: "AWAKE", reputationPoints: 1000, seichiSilver: 100 };
  Object.assign(vi.spyOn(client, "api" as never), {
    pets: testApi.pets,
    useUtils: testApi.useUtils,
  });
  vi.spyOn(UserContext, "useRequiredUserData").mockImplementation(
    () =>
      ({
        data: owner,
        timeDiff: 0,
        prepareUserUpdate: () => 1,
        updateUser: vi.fn(async () => {}),
      }) as never,
  );
  vi.spyOn(ContentBox, "default").mockImplementation(({ children, id }) => (
    <div id={id}>{children}</div>
  ));
  vi.spyOn(Image, "default").mockImplementation(({ alt }) => <img alt={alt} />);
  vi.spyOn(Link, "default").mockImplementation(({ href, children }) => (
    <a href={String(href)}>{children}</a>
  ));
  vi.spyOn(Confirm, "default").mockImplementation(({ title, onAccept, disabled }) => (
    <button
      type="button"
      disabled={disabled}
      onClick={(event) => onAccept?.(event, { close: () => undefined })}
    >
      Confirm {title}
    </button>
  ));
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("keeps a successful adoption intact while its claimed species leaves the daily offers and artwork is pending", async () => {
  let claimed:
    | (RouterInputs["pets"]["acquirePet"] & {
        id: string;
        rank: number;
        avatar: string | null;
        artRank: number;
        generationStatus: string;
      })
    | null = null;
  let remainingGenerations = 3;
  const { promise: generation, resolve: finishGeneration } = deferred<void>();
  const acquire = vi.fn((input: RouterInputs["pets"]["acquirePet"]) => {
    claimed = {
      ...input,
      id: "new-companion",
      rank: 1,
      avatar: null,
      artRank: 0,
      generationStatus: "PENDING",
    };
    return { success: true, message: "Companion adopted", petId: claimed.id };
  });
  const generate = vi.fn(async (input: RouterInputs["pets"]["generateAppearance"]) => {
    expect(input).toEqual({ petId: "new-companion" });
    remainingGenerations = 0;
    await generation;
    claimed = {
      ...claimed!,
      avatar: "/new-companion.webp",
      artRank: 1,
      generationStatus: "READY",
    };
    return { success: true, message: "Appearance ready" };
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const trpcClient = fakeTrpcClient(async (path, input) => {
    if (path === "pets.acquirePet")
      return acquire(input as RouterInputs["pets"]["acquirePet"]);
    if (path === "pets.generateAppearance")
      return generate(input as RouterInputs["pets"]["generateAppearance"]);
    if (path === "pets.getGenerationStatus")
      return petGenerationStatus(claimed ? [claimed] : []);
    if (path !== "pets.getPet") throw new Error(`Unexpected procedure ${path}`);
    return {
      pet: claimed,
      pets: claimed ? [claimed] : [],
      activePetId: claimed?.id ?? null,
      slots: 4,
      maxSlots: 6,
      dayKey,
      options: getDailyPetOptions(
        "owner",
        "NONE",
        initialPetSpecies,
        dayKey,
        claimed ? { dayKey, speciesIds: [claimed.speciesId] } : undefined,
      ),
      optionCount: 3,
      replacementCost: 0,
      replacementSilverCost: 0,
      canAcquire: true,
      generationLimit: 3,
      remainingGenerations,
      generationRetryAt: null,
    };
  });
  try {
    const view = render(
      <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
        <PetAcquisition />
      </TrpcTestProviders>,
    );
    await view.findByRole("group", { name: "Species" });
    expect(view.container.querySelector("#tutorial-pet-acquisition")).not.toBeNull();
    chooseFirstTraits(view);
    fireEvent.change(view.getByLabelText("Companion name"), {
      target: { value: "Miso" },
    });
    fireEvent.click(view.getByRole("radio", { name: "Male" }));
    fireEvent.click(view.getByRole("button", { name: "Meet my first companion" }));
    const profile = await view.findByRole("link", { name: "Open pet profile" });
    expect(profile.getAttribute("href")).toBe("/profile?tab=pet&petId=new-companion");
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    await queryClient.invalidateQueries();
    await view.findByText(/Painting Miso's portrait/);
    expect(view.getByText("Bond formed")).toBeDefined();
    // Painting shows its progress and the usual wait rather than a still frame.
    expect(view.getByRole("progressbar", { name: "Miso's portrait" })).toBeDefined();
    expect(view.getByText("Usually ready in about 20 seconds")).toBeDefined();
    expect(view.queryByRole("link", { name: "Contact support" })).toBeNull();
    // Attempts matter once an image fails, not while the first one is painted.
    expect(view.queryByText(/image attempts/)).toBeNull();
    expect(view.queryByRole("alert")?.textContent ?? null).toBeNull();
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(acquire).toHaveBeenCalledWith({
      name: "Miso",
      gender: "MALE",
      currency: "REPUTATION",
      dayKey,
      speciesId: options.species[0]!.id,
      paletteIndex: options.palettes[0]!.index,
      characteristicIndex: options.characteristics[0]!.index,
      auraIndex: options.auras[0]!.index,
    });
    finishGeneration();
    await view.findByText("Miso is ready to join you.");
    expect(view.queryByRole("alert")?.textContent ?? null).toBeNull();
    expect(acquire).toHaveBeenCalledTimes(1);
  } finally {
    finishGeneration();
    queryClient.clear();
  }
});

for (const collectionUnavailable of [false, true]) {
  it(
    collectionUnavailable
      ? "blocks another paid adoption until a failed collection check can recover the saved companion"
      : "recovers a parked companion after a lost adoption response and retries its image without another purchase",
    async () => {
      const active = {
        id: "active",
        name: "Existing",
        rank: 1,
        avatar: "/existing.webp",
        artRank: 1,
        generationStatus: "READY",
      };
      let claimed:
        | (RouterInputs["pets"]["acquirePet"] & {
            id: string;
            rank: number;
            avatar: string | null;
            artRank: number;
            generationStatus: string;
          })
        | null = null;
      let allowCollectionRead = !collectionUnavailable;
      const currency = collectionUnavailable ? "SEICHI_SILVER" : "REPUTATION";
      const price = collectionUnavailable ? "50 Seichi Silver" : "30 reputation";
      if (collectionUnavailable) owner.reputationPoints = 0;
      const acquire = vi.fn((input: RouterInputs["pets"]["acquirePet"]) => {
        claimed = {
          ...input,
          id: "new-companion",
          rank: 1,
          avatar: null,
          artRank: 0,
          generationStatus: "PENDING",
        };
        throw new Error("Adoption response interrupted");
      });
      const generate = vi.fn((input: RouterInputs["pets"]["generateAppearance"]) => {
        expect(input).toEqual({
          petId: "new-companion",
          appearance: {
            dayKey,
            paletteIndex: claimed!.paletteIndex,
            characteristicIndex: claimed!.characteristicIndex,
            auraIndex: claimed!.auraIndex,
          },
        });
        claimed = {
          ...claimed!,
          avatar: "/new-companion.webp",
          artRank: 1,
          generationStatus: "READY",
        };
        return { success: true, message: "Appearance ready" };
      });
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      });
      const profileKey = getQueryKey(testApi.profile.getUser, undefined, "query");
      queryClient.setQueryData(profileKey, { userData: owner });
      const getUser = vi.fn(async () => ({ userData: owner }));
      const profileObserver = new QueryObserver(queryClient, {
        queryKey: profileKey,
        queryFn: getUser,
        staleTime: Infinity,
      });
      const unsubscribeProfile = profileObserver.subscribe(() => {});
      const trpcClient = fakeTrpcClient(async (path, input) => {
        if (path === "pets.acquirePet")
          return acquire(input as RouterInputs["pets"]["acquirePet"]);
        if (path === "pets.generateAppearance")
          return generate(input as RouterInputs["pets"]["generateAppearance"]);
        if (path === "pets.getGenerationStatus")
          return petGenerationStatus([active, ...(claimed ? [claimed] : [])]);
        if (path !== "pets.getPet") throw new Error(`Unexpected procedure ${path}`);
        if (claimed && !allowCollectionRead) throw new Error("Collection unavailable");
        const selected =
          claimed && (input as RouterInputs["pets"]["getPet"])?.petId === claimed.id
            ? claimed
            : active;
        return {
          pet: selected,
          pets: [active, ...(claimed ? [claimed] : [])],
          activePetId: active.id,
          slots: 4,
          maxSlots: 6,
          dayKey,
          options,
          optionCount: 3,
          replacementCost: 30,
          replacementSilverCost: 50,
          canAcquire: true,
          generationLimit: 3,
          remainingGenerations: selected === active ? 0 : 3,
          generationRetryAt: null,
        };
      });
      try {
        const view = render(
          <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
            <PetAcquisition />
          </TrpcTestProviders>,
        );
        await view.findByRole("group", { name: "Species" });
        chooseFirstTraits(view);
        fireEvent.change(view.getByLabelText("Companion name"), {
          target: { value: "Miso" },
        });
        fireEvent.click(view.getByRole("radio", { name: "Male" }));
        if (collectionUnavailable)
          fireEvent.click(view.getByRole("radio", { name: "50 Seichi Silver" }));
        const confirm = view.getByRole("button", {
          name: `Confirm Form a new bond for ${price}?`,
        }) as HTMLButtonElement;
        expect(confirm.disabled).toBe(false);
        fireEvent.click(confirm);
        if (collectionUnavailable) {
          await view.findByText("Collection unavailable");
          expect(
            view.queryByRole("button", {
              name: `Confirm Form a new bond for ${price}?`,
            }),
          ).toBeNull();
          allowCollectionRead = true;
          fireEvent.click(view.getByRole("button", { name: "Try again" }));
        }
        const profile = await view.findByRole("link", { name: "Open pet profile" });
        expect(profile.getAttribute("href")).toBe(
          "/profile?tab=pet&petId=new-companion",
        );
        expect(acquire).toHaveBeenCalledTimes(1);
        expect(acquire).toHaveBeenCalledWith(expect.objectContaining({ currency }));
        fireEvent.click(await view.findByRole("button", { name: "Retry appearance" }));
        const dialog = await view.findByRole("dialog", {
          name: "Choose companion appearance",
        });
        fireEvent.click(
          within(dialog).getByRole("button", { name: "Generate appearance" }),
        );
        await waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
        expect(acquire).toHaveBeenCalledTimes(1);
        expect(getUser).toHaveBeenCalledTimes(1);
      } finally {
        unsubscribeProfile();
        queryClient.clear();
      }
    },
  );
}

it("loads a newly adopted companion rather than showing the active one in its place", async () => {
  const active = {
    id: "active",
    name: "Existing",
    rank: 1,
    avatar: "/existing.webp",
    artRank: 1,
    generationStatus: "READY",
  };
  let claimed:
    | (RouterInputs["pets"]["acquirePet"] & {
        id: string;
        rank: number;
        avatar: string | null;
        artRank: number;
        generationStatus: string;
      })
    | null = null;
  const claimedRead = deferred<void>();
  const generation = deferred<void>();
  const generate = vi.fn(async () => {
    await generation.promise;
    return { success: true, message: "Appearance ready" };
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const trpcClient = fakeTrpcClient(async (path, input) => {
    if (path === "pets.acquirePet") {
      claimed = {
        ...(input as RouterInputs["pets"]["acquirePet"]),
        id: "new-companion",
        rank: 1,
        avatar: null,
        artRank: 0,
        generationStatus: "PENDING",
      };
      return { success: true, message: "Companion adopted", petId: claimed.id };
    }
    if (path === "pets.generateAppearance") return generate();
    if (path === "pets.getGenerationStatus")
      return petGenerationStatus([active, ...(claimed ? [claimed] : [])]);
    if (path !== "pets.getPet") throw new Error(`Unexpected procedure ${path}`);
    const isClaimedRead =
      (input as RouterInputs["pets"]["getPet"])?.petId === "new-companion";
    if (isClaimedRead) await claimedRead.promise;
    return {
      pet: isClaimedRead ? claimed : active,
      pets: [active, ...(claimed ? [claimed] : [])],
      activePetId: active.id,
      slots: 4,
      maxSlots: 6,
      dayKey,
      options,
      optionCount: 3,
      replacementCost: 30,
      replacementSilverCost: 50,
      canAcquire: true,
      generationLimit: 3,
      remainingGenerations: 3,
      generationRetryAt: null,
    };
  });
  try {
    const view = render(
      <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
        <PetAcquisition />
      </TrpcTestProviders>,
    );
    await view.findByRole("group", { name: "Species" });
    chooseFirstTraits(view);
    fireEvent.change(view.getByLabelText("Companion name"), {
      target: { value: "Miso" },
    });
    fireEvent.click(view.getByRole("radio", { name: "Male" }));
    fireEvent.click(
      view.getByRole("button", { name: "Confirm Form a new bond for 30 reputation?" }),
    );
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    // The active companion's read stays behind until the new companion's own arrives.
    expect(view.getByText("Forming your new bond...")).toBeDefined();
    expect(view.queryByText("Existing")).toBeNull();
    expect(view.queryByRole("link", { name: "Open pet profile" })).toBeNull();
    claimedRead.resolve();
    const profile = await view.findByRole("link", { name: "Open pet profile" });
    expect(profile.getAttribute("href")).toBe("/profile?tab=pet&petId=new-companion");
    expect(view.getByRole("heading", { name: "Miso" })).toBeDefined();
  } finally {
    claimedRead.resolve();
    generation.resolve();
    queryClient.clear();
  }
});

it.each(["returned failure", "transport error"])(
  "refreshes companion data without fetching the profile after an appearance %s",
  async (outcome) => {
    const message =
      outcome === "returned failure"
        ? "Appearance could not be generated"
        : "Appearance response interrupted";
    const pet = {
      id: "saved",
      name: "Miso",
      rank: 2,
      avatar: "/miso.webp",
      artRank: 1,
      generationStatus: "FAILED",
    };
    const { view, queryClient, mutations } = renderAcquisition(
      { pet, pets: [pet], canAcquire: false },
      () => {
        if (outcome === "transport error") throw new Error(message);
        return { success: false, message };
      },
    );
    const profileKey = getQueryKey(testApi.profile.getUser, undefined, "query");
    const collectionKey = getQueryKey(testApi.pets.getCollection, undefined, "query");
    queryClient.setQueryData(profileKey, { userData: owner });
    queryClient.setQueryData(collectionKey, [pet]);
    const getUser = vi.fn(async () => ({ userData: owner }));
    const getCollection = vi.fn(async () => [pet]);
    const profileObserver = new QueryObserver(queryClient, {
      queryKey: profileKey,
      queryFn: getUser,
      staleTime: Infinity,
    });
    const collectionObserver = new QueryObserver(queryClient, {
      queryKey: collectionKey,
      queryFn: getCollection,
      staleTime: Infinity,
    });
    const unsubscribeProfile = profileObserver.subscribe(() => {});
    const unsubscribeCollection = collectionObserver.subscribe(() => {});
    try {
      fireEvent.click(await view.findByRole("button", { name: "Retry appearance" }));
      await view.findByText(message);
      await waitFor(() =>
        expect(
          (view.getByRole("button", { name: "Retry appearance" }) as HTMLButtonElement)
            .disabled,
        ).toBe(false),
      );
      expect(mutations).toHaveBeenCalledTimes(1);
      expect(mutations).toHaveBeenCalledWith("pets.generateAppearance", {
        petId: pet.id,
      });
      expect(getUser).not.toHaveBeenCalled();
      expect(getCollection).toHaveBeenCalledTimes(1);
      expect(
        queryClient.getQueryState(getQueryKey(testApi.pets.getPet, undefined, "query"))
          ?.dataUpdateCount,
      ).toBe(2);
      expect(view.getByRole("alert").textContent).toBe(message);
    } finally {
      unsubscribeProfile();
      unsubscribeCollection();
      queryClient.clear();
    }
  },
);

for (const federalStatus of ["NONE", "GOLD"] as const) {
  it(`guides ${federalStatus} accounts through one trait at a time and preserves choices when going back`, async () => {
    const dailyOptions = getDailyPetOptions(
      "owner",
      federalStatus,
      initialPetSpecies,
      dayKey,
    );
    const { view, queryClient, updateData } = renderAcquisition({
      options: dailyOptions,
      optionCount: dailyOptions.species.length,
    });
    try {
      await view.findByRole("group", { name: "Species" });
      expect(view.getAllByRole("radio")).toHaveLength(dailyOptions.species.length);
      expect(view.queryByLabelText("Companion name")).toBeNull();
      expect(
        view.queryByRole("button", { name: "Meet my first companion" }),
      ).toBeNull();
      expect(
        view.getByRole("button", { name: "Continue" }).getAttribute("aria-disabled"),
      ).toBe("true");
      expect(view.queryByLabelText("Selected traits")).toBeNull();
      expect(view.queryByText(/: choose/)).toBeNull();
      const details = view.getByText("About daily choices").closest("details")!;
      expect(details.open).toBe(false);
      expect(
        view.container.querySelector("form")!.compareDocumentPosition(details) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).not.toBe(0);

      fireEvent.click(view.getAllByRole("radio")[0]!);
      expect(view.getByLabelText("Selected traits").textContent).toBe(
        dailyOptions.species[0]!.name,
      );
      fireEvent.click(view.getByRole("button", { name: "Continue" }));
      expect(view.getByRole("group", { name: "Colour palette" })).toBeDefined();
      fireEvent.click(view.getAllByRole("radio")[0]!);
      fireEvent.click(view.getByRole("button", { name: "Back" }));
      expect((view.getAllByRole("radio")[0] as HTMLInputElement).checked).toBe(true);
      fireEvent.click(view.getByRole("button", { name: "Continue" }));
      expect((view.getAllByRole("radio")[0] as HTMLInputElement).checked).toBe(true);
      for (const title of ["Colour palette", "Defining characteristic", "Aura"]) {
        expect(view.getByRole("group", { name: title })).toBeDefined();
        expect(view.getAllByRole("radio")).toHaveLength(dailyOptions.species.length);
        fireEvent.click(view.getAllByRole("radio")[0]!);
        fireEvent.click(view.getByRole("button", { name: "Continue" }));
      }
      // Only the required gender choice remains on the naming step.
      expect(view.getAllByRole("radio")).toHaveLength(2);
      const meet = view.getByRole("button", {
        name: "Meet my first companion",
      }) as HTMLButtonElement;
      expect(meet.getAttribute("aria-disabled")).toBe("true");
      fireEvent.change(view.getByLabelText("Companion name"), {
        target: { value: "Miso" },
      });
      expect(meet.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(view.getByRole("radio", { name: "Female" }));
      expect(meet.getAttribute("aria-disabled")).toBeNull();
      for (const entries of Object.values(dailyOptions)) {
        expect(view.getByText(new RegExp(entries[0]!.name))).toBeDefined();
      }
      expect(view.getByLabelText("Selected traits").textContent).toBe(
        Object.values(dailyOptions)
          .map((entries) => entries[0]!.name)
          .join(" · "),
      );
      expect(view.queryByRole("link", { name: "Manage my collection" })).toBeNull();

      const tomorrow = "2026-10-17";
      await updateData({
        dayKey: tomorrow,
        options: getDailyPetOptions(
          "owner",
          federalStatus,
          initialPetSpecies,
          tomorrow,
        ),
      });
      await view.findByText(
        "A new UTC day has begun. Choose from today's refreshed options.",
      );
      expect(view.getByRole("group", { name: "Species" })).toBeDefined();
      expect(view.queryByLabelText("Companion name")).toBeNull();
      expect(
        view
          .getAllByRole("radio")
          .every((radio) => !(radio as HTMLInputElement).checked),
      ).toBe(true);
      expect(
        view.getByRole("button", { name: "Continue" }).getAttribute("aria-disabled"),
      ).toBe("true");
    } finally {
      queryClient.clear();
    }
  });
}

it("says beside a dimmed step button what is missing and answers every press on it", async () => {
  const { view, queryClient, mutations } = renderAcquisition({});
  try {
    await view.findByRole("group", { name: "Species" });
    const missing = () => view.container.querySelector("#pet-step-missing");
    const continueButton = () => view.getByRole("button", { name: "Continue" });
    expect(missing()?.textContent).toBe("Choose a species to continue.");
    expect(continueButton().getAttribute("aria-disabled")).toBe("true");
    expect(continueButton().getAttribute("aria-describedby")).toBe("pet-step-missing");
    expect(missing()?.className).not.toContain("animate-tutorial-nudge");

    // A press stays on the step, shakes the hint and moves to the choices it waits on.
    fireEvent.click(continueButton());
    expect(view.getByRole("group", { name: "Species" })).toBeDefined();
    expect(missing()?.className).toContain("animate-tutorial-nudge");
    expect(document.activeElement).toBe(view.getAllByRole("radio")[0]!);
    const firstNudge = missing();
    fireEvent.click(continueButton());
    // Each press replays the shake.
    expect(missing()).not.toBe(firstNudge);

    fireEvent.click(view.getAllByRole("radio")[0]!);
    expect(missing()).toBeNull();
    expect(continueButton().getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(continueButton());
    // The next step's button sits where the last one was; its hint starts calm.
    expect(view.getByRole("group", { name: "Colour palette" })).toBeDefined();
    expect(missing()?.textContent).toBe("Choose a colour palette to continue.");
    expect(missing()?.className).not.toContain("animate-tutorial-nudge");
    fireEvent.click(view.getAllByRole("radio")[0]!);
    fireEvent.click(continueButton());
    expect(missing()?.textContent).toBe(
      "Choose its defining characteristic to continue.",
    );
    fireEvent.click(view.getAllByRole("radio")[0]!);
    fireEvent.click(continueButton());
    expect(missing()?.textContent).toBe("Choose an aura to continue.");
    fireEvent.click(view.getAllByRole("radio")[0]!);
    fireEvent.click(continueButton());

    const meet = view.getByRole("button", { name: "Meet my first companion" });
    expect(missing()?.textContent).toBe(
      "Name your companion and choose its gender to continue.",
    );
    expect(meet.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(meet);
    expect(document.activeElement).toBe(view.getByLabelText("Companion name"));
    expect(missing()?.className).toContain("animate-tutorial-nudge");
    fireEvent.change(view.getByLabelText("Companion name"), {
      target: { value: "Miso" },
    });
    expect(missing()?.textContent).toBe("Choose its gender to continue.");
    fireEvent.click(meet);
    expect(document.activeElement).toBe(view.getByRole("radio", { name: "Male" }));
    expect(mutations).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("radio", { name: "Female" }));
    expect(missing()).toBeNull();
    expect(meet.getAttribute("aria-disabled")).toBeNull();
    expect(meet.getAttribute("aria-describedby")).toBeNull();
  } finally {
    queryClient.clear();
  }
});

it("paces a portrait being painted from its server start and admits a slow one", async () => {
  const startedAgo = (seconds: number) => ({
    id: "saved",
    name: "Miso",
    rank: 1,
    avatar: null,
    artRank: 0,
    generationStatus: "GENERATING",
    generationStartedAt: new Date(Date.now() - seconds * 1000),
  });
  // Each case allows for the time the render itself takes.
  for (const [seconds, label, percents] of [
    [12, /^[78] s left$/, [54, 55, 56]],
    [40, /^Almost there$/, [95]],
  ] as const) {
    const pet = startedAgo(seconds);
    const { view, queryClient } = renderAcquisition({
      pet,
      pets: [pet],
      activePetId: pet.id,
      generationRetryAt: new Date(Date.now() + 60_000),
    });
    try {
      await view.findByText(/Painting Miso's portrait/);
      const bar = view.getByRole("progressbar", { name: "Miso's portrait" });
      expect(percents.map(String)).toContain(bar.getAttribute("aria-valuenow")!);
      expect(view.getByText(label)).toBeDefined();
      expect(
        view.getByText(
          seconds > 20
            ? "Taking a little longer than usual"
            : "Usually ready in about 20 seconds",
        ),
      ).toBeDefined();
      expect(view.getByText(/You can leave this page/)).toBeDefined();
    } finally {
      queryClient.clear();
      cleanup();
    }
  }
});

it("paces a retried portrait from its new request rather than the expired attempt", async () => {
  const expired = {
    id: "saved",
    name: "Miso",
    rank: 1,
    avatar: null,
    artRank: 0,
    generationStatus: "GENERATING",
    generationStartedAt: new Date(Date.now() - 10 * 60_000),
    paletteIndex: options.palettes[0]!.index,
    characteristicIndex: options.characteristics[0]!.index,
    auraIndex: options.auras[0]!.index,
  };
  const generation = deferred<unknown>();
  const { view, queryClient, updateData } = renderAcquisition(
    {
      pet: expired,
      pets: [expired],
      activePetId: expired.id,
      generationRetryAt: new Date(Date.now() - 1000),
    },
    () => generation.promise,
  );
  try {
    fireEvent.click(await view.findByRole("button", { name: "Retry appearance" }));
    const dialog = await view.findByRole("dialog", {
      name: "Choose companion appearance",
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Generate appearance" }),
    );
    await view.findByText(/Painting Miso's portrait/);
    expect(view.getByText("Usually ready in about 20 seconds")).toBeDefined();
    expect(view.queryByText("Almost there")).toBeNull();
    // The new attempt's server start takes over once it is read.
    const retried = { ...expired, generationStartedAt: new Date(Date.now() - 12_000) };
    await updateData({
      pet: retried,
      pets: [retried],
      generationRetryAt: new Date(Date.now() + 60_000),
    });
    await waitFor(() => expect(view.getByText(/^[78] s left$/)).toBeDefined());
  } finally {
    generation.resolve({ success: true, message: "Appearance ready" });
    queryClient.clear();
  }
});

it("preserves the current draft when a claimed species is removed from the offers", async () => {
  const { view, queryClient, updateData } = renderAcquisition({});
  try {
    await view.findByRole("group", { name: "Species" });
    chooseFirstTraits(view);
    fireEvent.change(view.getByLabelText("Companion name"), {
      target: { value: "Miso" },
    });
    fireEvent.click(view.getByRole("radio", { name: "Male" }));
    await updateData({ options: { ...options, species: options.species.slice(1) } });
    await waitFor(() =>
      expect(view.getByLabelText("Selected traits").textContent).toBe(
        [
          options.palettes[0]!.name,
          options.characteristics[0]!.name,
          options.auras[0]!.name,
        ].join(" · "),
      ),
    );
    expect(view.queryByRole("alert")?.textContent ?? null).toBeNull();
    expect((view.getByLabelText("Companion name") as HTMLInputElement).value).toBe(
      "Miso",
    );
    expect(view.getByText("Step 5 of 5")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Back" }));
    expect((view.getAllByRole("radio")[0] as HTMLInputElement).checked).toBe(true);
  } finally {
    queryClient.clear();
  }
});

it("sends the naming step back to an earlier trait a refresh no longer offers", async () => {
  const { view, queryClient, mutations, updateData } = renderAcquisition({});
  try {
    await view.findByRole("group", { name: "Species" });
    chooseFirstTraits(view);
    fireEvent.change(view.getByLabelText("Companion name"), {
      target: { value: "Miso" },
    });
    fireEvent.click(view.getByRole("radio", { name: "Male" }));
    await updateData({ options: { ...options, species: options.species.slice(1) } });
    const missing = () => view.container.querySelector("#pet-step-missing");
    await waitFor(() =>
      expect(missing()?.textContent).toBe("Choose a species again to continue."),
    );
    const meet = view.getByRole("button", { name: "Meet my first companion" });
    expect(meet.getAttribute("aria-disabled")).toBe("true");
    expect(meet.getAttribute("aria-describedby")).toBe("pet-step-missing");
    fireEvent.click(meet);
    expect(view.getByRole("group", { name: "Species" })).toBeDefined();
    expect(missing()?.textContent).toBe("Choose a species to continue.");
    expect(missing()?.className).toContain("animate-tutorial-nudge");
    expect(mutations).not.toHaveBeenCalled();
    fireEvent.click(view.getAllByRole("radio")[0]!);
    for (let step = 0; step < 4; step++)
      fireEvent.click(view.getByRole("button", { name: "Continue" }));
    expect((view.getByLabelText("Companion name") as HTMLInputElement).value).toBe(
      "Miso",
    );
    expect(missing()).toBeNull();
    expect(
      view
        .getByRole("button", { name: "Meet my first companion" })
        .getAttribute("aria-disabled"),
    ).toBeNull();
  } finally {
    queryClient.clear();
  }
});

it.each(["optionCount", "palettes", "characteristics", "auras"] as const)(
  "refreshes the draft when %s changes within the same day",
  async (changed) => {
    const { view, queryClient, updateData } = renderAcquisition({});
    try {
      await view.findByRole("group", { name: "Species" });
      fireEvent.click(view.getAllByRole("radio")[0]!);
      fireEvent.click(view.getByRole("button", { name: "Continue" }));
      expect(view.getByRole("group", { name: "Colour palette" })).toBeDefined();
      await updateData(
        changed === "optionCount"
          ? { optionCount: 4 }
          : { options: { ...options, [changed]: [...options[changed]].reverse() } },
      );
      await view.findByText(
        "Your available companion traits changed. Review the choices again.",
      );
      expect(view.getByRole("group", { name: "Species" })).toBeDefined();
      expect(view.queryByLabelText("Selected traits")).toBeNull();
      expect(
        view.getByRole("button", { name: "Continue" }).getAttribute("aria-disabled"),
      ).toBe("true");
    } finally {
      queryClient.clear();
    }
  },
);

it("explains the collection limit while allowing every trait to be previewed without adopting", async () => {
  const { view, queryClient, mutations } = renderAcquisition({
    pets: Array.from({ length: 6 }, (_, index) => ({ id: `pet-${index}` })),
    slots: 6,
    replacementCost: 30,
    replacementSilverCost: 50,
    canAcquire: false,
    unavailableReason:
      "Unlock another collection slot or release a companion before adopting another.",
  });
  try {
    const reason = await view.findByText(
      "Your collection is full. Release a companion before adopting another.",
    );
    expect(view.getByText("6 / 6 collection slots")).toBeDefined();
    expect(
      view.getByRole("link", { name: "Manage my collection" }).getAttribute("href"),
    ).toBe("/profile?tab=pet");
    expect(view.queryByRole("group", { name: "Species" })).toBeNull();
    expect(view.queryByText("About daily choices")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Preview today's choices" }));
    const choices = view.getByRole("group", { name: "Species" });
    expect(
      reason.compareDocumentPosition(choices) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(view.queryByText(/Unlock another collection slot/)).toBeNull();
    expect(
      view.getAllByRole("radio").every((radio) => !radio.matches(":disabled")),
    ).toBe(true);
    for (const title of [
      "Species",
      "Colour palette",
      "Defining characteristic",
      "Aura",
    ]) {
      expect(view.getByRole("group", { name: title })).toBeTruthy();
      fireEvent.click(view.getAllByRole("radio")[0]!);
      fireEvent.click(view.getByRole("button", { name: "Continue" }));
    }
    fireEvent.change(view.getByRole("textbox", { name: "Companion name" }), {
      target: { value: "Preview" },
    });
    const meet = view.getByRole("button", {
      name: "Confirm Form a new bond for 30 reputation?",
    }) as HTMLButtonElement;
    expect(meet.disabled).toBe(true);
    fireEvent.click(meet);
    fireEvent.submit(meet.closest("form")!);
    expect(mutations).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Hide today's choices" }));
    expect(view.queryByRole("textbox", { name: "Companion name" })).toBeNull();
    expect(view.queryByText("About daily choices")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Preview today's choices" }));
    expect(
      (view.getByRole("textbox", { name: "Companion name" }) as HTMLInputElement).value,
    ).toBe("Preview");
  } finally {
    queryClient.clear();
  }
});

it("keeps a full collection focused on management without duplicating the ready companion or release action", async () => {
  const pet = {
    id: "existing",
    name: "Bobby",
    rank: 1,
    avatar: "/existing.webp",
    artRank: 1,
    generationStatus: "READY",
  };
  const { view, queryClient } = renderAcquisition({
    pet,
    pets: [pet],
    activePetId: pet.id,
    canAcquire: false,
    unavailableReason:
      "Unlock another collection slot or release a companion before adopting another.",
  });
  try {
    await view.findByText("1 / 1 collection slots");
    expect(view.getByText("Your collection is full")).toBeDefined();
    expect(view.getByRole("link", { name: "Manage my collection" })).toBeDefined();
    expect(view.queryByRole("img", { name: "Bobby" })).toBeNull();
    expect(view.queryByRole("link", { name: "View companion" })).toBeNull();
    expect(view.queryByRole("button", { name: /Release/ })).toBeNull();
    expect(view.queryByRole("group", { name: "Species" })).toBeNull();
    expect(view.queryByText("About daily choices")).toBeNull();
  } finally {
    queryClient.clear();
  }
});

for (const generationStatus of ["PENDING", "FAILED", "GENERATING"]) {
  it(`preserves ${generationStatus.toLowerCase()} appearance recovery when the collection is full`, async () => {
    const pet = {
      id: "saved",
      name: "Miso",
      rank: 1,
      avatar: null,
      artRank: 0,
      generationStatus,
      paletteIndex: options.palettes[0]!.index,
      characteristicIndex: options.characteristics[0]!.index,
      auraIndex: options.auras[0]!.index,
    };
    const { view, queryClient, mutations } = renderAcquisition({
      pet,
      pets: [pet],
      activePetId: pet.id,
      canAcquire: false,
      generationRetryAt:
        generationStatus === "GENERATING" ? new Date(Date.now() + 60_000) : null,
      unavailableReason:
        "Unlock another collection slot or release a companion before adopting another.",
    });
    try {
      const profile = await view.findByRole("link", { name: "View companion" });
      expect(profile.getAttribute("href")).toBe("/profile?tab=pet&petId=saved");
      expect(view.queryByRole("group", { name: "Species" })).toBeNull();
      expect(view.queryByRole("button", { name: /Release/ })).toBeNull();
      if (generationStatus === "GENERATING") {
        expect(view.getByText(/Painting Miso's portrait/)).toBeDefined();
        expect(view.queryByRole("button", { name: "Retry appearance" })).toBeNull();
      } else {
        fireEvent.click(view.getByRole("button", { name: "Retry appearance" }));
        const dialog = await view.findByRole("dialog", {
          name: "Choose companion appearance",
        });
        expect(within(dialog).getAllByRole("combobox")).toHaveLength(3);
        expect(mutations).not.toHaveBeenCalled();
        fireEvent.click(
          within(dialog).getByRole("button", { name: "Generate appearance" }),
        );
        await waitFor(() =>
          expect(mutations).toHaveBeenCalledWith("pets.generateAppearance", {
            petId: "saved",
            appearance: {
              dayKey,
              paletteIndex: pet.paletteIndex,
              characteristicIndex: pet.characteristicIndex,
              auraIndex: pet.auraIndex,
            },
          }),
        );
        expect(mutations).toHaveBeenCalledTimes(1);
      }
    } finally {
      queryClient.clear();
    }
  });
}

it.each([1, 2])(
  "offers support for an exhausted rank %s appearance and restores retry after a reset",
  async (rank) => {
    const pet = {
      id: "saved",
      name: "Miso",
      rank,
      avatar: rank === 1 ? null : "/miso.webp",
      artRank: rank - 1,
      generationStatus: "FAILED",
      paletteIndex: options.palettes[0]!.index,
      characteristicIndex: options.characteristics[0]!.index,
      auraIndex: options.auras[0]!.index,
    };
    const { view, queryClient, mutations, updateData } = renderAcquisition({
      pet,
      pets: [pet],
      canAcquire: false,
      remainingGenerations: 0,
      generationRetryAt: new Date(Date.now() + 60_000),
    });
    try {
      const support = await view.findByRole("link", { name: "Contact support" });
      expect(support.getAttribute("href")).toBe("/support");
      expect(
        view.getByText(/request an image attempt reset for this companion/),
      ).toBeDefined();
      expect(view.queryByText(/Finish its appearance for free/)).toBeNull();
      expect(view.queryByRole("button", { name: "Retry appearance" })).toBeNull();
      expect(view.queryByText(/Appearance retry available in/)).toBeNull();
      expect(mutations).not.toHaveBeenCalled();

      await updateData({ remainingGenerations: 1, generationRetryAt: null });
      const retry = (await view.findByRole("button", {
        name: "Retry appearance",
      })) as HTMLButtonElement;
      expect(retry.disabled).toBe(false);
      expect(view.queryByRole("link", { name: "Contact support" })).toBeNull();
      fireEvent.click(retry);
      if (rank === 1) {
        const dialog = await view.findByRole("dialog", {
          name: "Choose companion appearance",
        });
        fireEvent.click(
          within(dialog).getByRole("button", { name: "Generate appearance" }),
        );
      }
      await waitFor(() =>
        expect(mutations).toHaveBeenCalledWith(
          "pets.generateAppearance",
          rank === 1
            ? {
                petId: pet.id,
                appearance: {
                  dayKey,
                  paletteIndex: pet.paletteIndex,
                  characteristicIndex: pet.characteristicIndex,
                  auraIndex: pet.auraIndex,
                },
              }
            : { petId: pet.id },
        ),
      );
    } finally {
      queryClient.clear();
    }
  },
);

it.each(["FAILED", "READY"])(
  "keeps the final active attempt pending until its %s outcome",
  async (generationStatus) => {
    const pet = {
      id: "saved",
      name: "Miso",
      rank: 1,
      avatar: null,
      artRank: 0,
      generationStatus: "GENERATING",
    };
    const { view, queryClient, updateData } = renderAcquisition({
      pet,
      pets: [pet],
      canAcquire: false,
      remainingGenerations: 0,
      generationRetryAt: new Date(Date.now() + 60_000),
    });
    try {
      await view.findByText(/Painting Miso's portrait/);
      expect(view.queryByRole("link", { name: "Contact support" })).toBeNull();
      expect(view.queryByRole("button", { name: "Retry appearance" })).toBeNull();
      expect(view.queryByText(/Appearance retry available in/)).toBeNull();

      const completed = {
        ...pet,
        generationStatus,
        artRank: generationStatus === "READY" ? 1 : 0,
        avatar: generationStatus === "READY" ? "/miso.webp" : null,
      };
      await updateData({ pet: completed, pets: [completed] });
      if (generationStatus === "FAILED") {
        await view.findByRole("link", { name: "Contact support" });
      } else {
        await waitFor(() =>
          expect(view.queryByText(/Painting Miso's portrait/)).toBeNull(),
        );
        expect(view.queryByRole("link", { name: "Contact support" })).toBeNull();
        expect(view.queryByRole("button", { name: "Retry appearance" })).toBeNull();
      }
    } finally {
      queryClient.clear();
    }
  },
);

it("offers support once an exhausted generation lease has expired", async () => {
  const pet = {
    id: "saved",
    name: "Miso",
    rank: 1,
    avatar: null,
    artRank: 0,
    generationStatus: "GENERATING",
  };
  const { view, queryClient } = renderAcquisition({
    pet,
    pets: [pet],
    canAcquire: false,
    remainingGenerations: 0,
    generationRetryAt: new Date(Date.now() - 1000),
  });
  try {
    await view.findByRole("link", { name: "Contact support" });
    expect(view.queryByText(/Painting Miso's portrait/)).toBeNull();
    expect(view.queryByRole("button", { name: "Retry appearance" })).toBeNull();
  } finally {
    queryClient.clear();
  }
});

it.each([1, 6])(
  "preserves exhausted daily-offer guidance and free appearance recovery in a full collection (max slots: %s)",
  async (maxSlots) => {
    const message =
      "You have adopted all of today's companion species. New choices arrive at midnight UTC.";
    const pet = {
      id: "saved",
      name: "Miso",
      rank: 1,
      avatar: null,
      artRank: 0,
      generationStatus: "FAILED",
      paletteIndex: options.palettes[0]!.index,
      characteristicIndex: options.characteristics[0]!.index,
      auraIndex: options.auras[0]!.index,
    };
    const { view, queryClient, mutations } = renderAcquisition({
      pet,
      pets: [pet],
      activePetId: pet.id,
      maxSlots,
      options: { ...options, species: [] },
      canAcquire: false,
      unavailableReason: message,
    });
    try {
      await view.findByText(message);
      expect(view.getByRole("link", { name: "Manage my collection" })).toBeDefined();
      expect(view.queryByText(/Release a companion before adopting/)).toBeNull();
      expect(view.queryByRole("group", { name: "Species" })).toBeNull();
      expect(
        view.queryByRole("button", { name: "Preview today's choices" }),
      ).toBeNull();
      fireEvent.click(view.getByRole("button", { name: "Retry appearance" }));
      const dialog = await view.findByRole("dialog", {
        name: "Choose companion appearance",
      });
      expect(within(dialog).getAllByRole("combobox")).toHaveLength(3);
      expect(mutations).not.toHaveBeenCalled();
    } finally {
      queryClient.clear();
    }
  },
);

it("checks only the selected adoption currency and preserves the companion draft when changing payment", async () => {
  owner.reputationPoints = 0;
  owner.seichiSilver = 50;
  const { view, queryClient, mutations, updateData } = renderAcquisition({
    replacementCost: 30,
    replacementSilverCost: 50,
  });
  try {
    await view.findByRole("group", { name: "Species" });
    for (const title of [
      "Species",
      "Colour palette",
      "Defining characteristic",
      "Aura",
    ]) {
      fireEvent.click(view.getByRole("group", { name: title }).querySelector("input")!);
      fireEvent.click(view.getByRole("button", { name: "Continue" }));
    }
    fireEvent.change(view.getByLabelText("Companion name"), {
      target: { value: "Miso" },
    });
    fireEvent.click(view.getByRole("radio", { name: "Male" }));
    let confirm = view.getByRole("button", {
      name: "Confirm Form a new bond for 30 reputation?",
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(mutations).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("radio", { name: "50 Seichi Silver" }));
    confirm = view.getByRole("button", {
      name: "Confirm Form a new bond for 50 Seichi Silver?",
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    expect((view.getByLabelText("Companion name") as HTMLInputElement).value).toBe(
      "Miso",
    );
    owner.seichiSilver = 49;
    await updateData({});
    await waitFor(() => expect(confirm.disabled).toBe(true));
    owner.reputationPoints = 30;
    await updateData({});
    fireEvent.click(view.getByRole("radio", { name: "30 reputation" }));
    confirm = view.getByRole("button", {
      name: "Confirm Form a new bond for 30 reputation?",
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(mutations).toHaveBeenCalledWith(
        "pets.acquirePet",
        expect.objectContaining({ name: "Miso", currency: "REPUTATION" }),
      ),
    );
    await view.findByText(
      "Your collection was checked and no new matching companion was found. You can try adopting again.",
    );
    expect((view.getByLabelText("Companion name") as HTMLInputElement).value).toBe(
      "Miso",
    );
  } finally {
    queryClient.clear();
  }
});

for (const isFull of [false, true]) {
  it(`explains an unavailable species catalogue ${isFull ? "at full capacity" : "with room available"} without an empty wizard or preview action`, async () => {
    const message =
      "The Bondkeepers are not offering new companions right now. Please check back later.";
    const { view, queryClient, mutations } = renderAcquisition({
      pets: isFull ? [{ id: "existing" }] : [],
      options: { ...options, species: [] },
      canAcquire: false,
      unavailableReason: message,
    });
    try {
      await view.findByText(message);
      expect(view.queryByRole("group", { name: "Species" })).toBeNull();
      expect(view.queryByRole("button", { name: "Continue" })).toBeNull();
      expect(
        view.queryByRole("button", { name: "Preview today's choices" }),
      ).toBeNull();
      expect(mutations).not.toHaveBeenCalled();
    } finally {
      queryClient.clear();
    }
  });
}

/** Take the first option through the species, palette, characteristic and aura steps. */
function chooseFirstTraits(view: RenderResult) {
  for (const field of [
    "speciesId",
    "paletteIndex",
    "characteristicIndex",
    "auraIndex",
  ]) {
    fireEvent.click(view.container.querySelector(`input[name="pet-${field}"]`)!);
    fireEvent.click(view.getByRole("button", { name: "Continue" }));
  }
}

function renderAcquisition(
  initialData: Record<string, unknown>,
  mutate?: (procedure: string, input: unknown) => unknown,
) {
  let data = {
    pet: null,
    pets: [],
    activePetId: null,
    slots: 1,
    maxSlots: 6,
    dayKey,
    options,
    optionCount: 3,
    replacementCost: 0,
    replacementSilverCost: 0,
    canAcquire: true,
    canAdoptSanctuaryPup: true,
    generationLimit: 3,
    remainingGenerations: 3,
    generationRetryAt: null,
    unavailableReason: null,
    ...initialData,
  };
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const mutations = vi.fn();
  const trpcClient = testApi.createClient({
    links: [
      () =>
        ({ op }) =>
          observable((observer) => {
            if (op.path === "pets.getGenerationStatus") {
              observer.next({ result: { data: petGenerationStatus(data.pets) } });
              observer.complete();
              return;
            }
            if (op.path !== "pets.getPet") {
              mutations(op.path, op.input);
              if (mutate) {
                void Promise.resolve()
                  .then(() => mutate(op.path, op.input))
                  .then(
                    (data) => {
                      observer.next({ result: { data } });
                      observer.complete();
                    },
                    (error) => observer.error(TRPCClientError.from(error)),
                  );
                return;
              }
              observer.error(
                TRPCClientError.from(new Error(`Unexpected procedure ${op.path}`)),
              );
              return;
            }
            observer.next({ result: { data } });
            observer.complete();
          }),
    ],
  });
  const view = render(
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <PetAcquisition />
    </TrpcTestProviders>,
  );
  return {
    view,
    queryClient,
    mutations,
    updateData: async (updated: Record<string, unknown>) => {
      data = { ...data, ...updated };
      await queryClient.invalidateQueries();
    },
  };
}

it.each(["already bonded", "adopting before handover", "adopting after handover"])(
  "keeps one explanation of the two calls for an unguided owner %s",
  async (timing) => {
    const { pup, sanctuary, debrief } = STARTER_QUEST_OBJECTIVES;
    const returned = { id: sanctuary, done: timing === "already bonded" };
    const finish = vi.fn();
    vi.spyOn(storyOffer, "useStoryOffer").mockImplementation((step) => {
      const id = step?.objectiveId;
      if (id !== sanctuary && id !== debrief) return;
      const answer =
        id === sanctuary
          ? {
              text: "Hand over the pup",
              choose: () => {
                returned.done = true;
              },
            }
          : { text: "Thank you", choose: finish };
      return {
        questId: TUTORIAL_STARTER_QUEST_ID,
        isPending: false,
        dialog: { id, description: "", answers: [answer] },
      };
    });
    Object.assign(owner, {
      tutorialOn: false,
      sector: TUTORIAL_WAKE_SECTOR,
      petAcquisitions: returned.done ? 1 : 0,
      userQuests: [{ questId: TUTORIAL_STARTER_QUEST_ID, completed: 0, endAt: null }],
      questData: [
        {
          id: TUTORIAL_STARTER_QUEST_ID,
          goals: [{ id: pup, done: true, collected: true }, returned],
        },
      ],
    });
    const paid = { replacementCost: 10, canAdoptSanctuaryPup: false };
    const { view, queryClient, updateData } = renderAcquisition(
      returned.done ? paid : {},
      (procedure) =>
        procedure === "pets.acquirePet"
          ? { success: true, petId: "new" }
          : { success: true },
    );
    try {
      await view.findByRole("region", { name: "Bondkeeper elder" });
      if (timing === "adopting before handover") {
        chooseFirstTraits(view);
        fireEvent.change(view.getByLabelText("Companion name"), {
          target: { value: "Miso" },
        });
        fireEvent.click(view.getByRole("radio", { name: "Female" }));
        fireEvent.click(view.getByRole("button", { name: "Meet my first companion" }));
        await view.findByRole("link", { name: "Open pet profile" });
        await updateData(paid);
      }
      if (!returned.done) {
        expect(view.queryByText(/hounds yelp twice/)).toBeNull();
        fireEvent.click(view.getByRole("button", { name: "Hand over the pup" }));
        await updateData({});
      }
      if (timing === "adopting after handover") {
        await view.findByText(/hounds yelp twice/);
        expect(view.container.textContent).toContain("first bond is free");
        fireEvent.click(
          view.getByRole("button", {
            name: "Confirm Adopt Kuro as your free companion?",
          }),
        );
        await view.findByRole("link", { name: "Open pet profile" });
      }
      const lemu = await view.findByRole("region", { name: "Lemu" });
      const elder = view.getByRole("region", { name: "Bondkeeper elder" });
      expect(elder.textContent).toContain("hounds yelp twice");
      expect(view.container.textContent).not.toContain("first bond is free");
      expect(view.container.querySelector("#tutorial-sanctuary-pup")).toBeNull();
      fireEvent.click(within(lemu).getByRole("button", { name: "Thank you" }));
      expect(finish).toHaveBeenCalledTimes(1);
    } finally {
      queryClient.clear();
    }
  },
);

it("offers the Sanctuary pup without assuming an Express graduate rescued it", async () => {
  Object.assign(owner, { userQuests: [], questData: [] });
  const { view, queryClient } = renderAcquisition({});
  try {
    const offer = await view.findByRole("region", {
      name: "Choose your first companion",
    });
    expect(offer.textContent).toContain("The Sanctuary pup noses your hand");
    expect(offer.textContent).not.toContain("you rescued");
    expect(offer.textContent).toContain("Design your own");
  } finally {
    queryClient.clear();
  }
});

it("offers the rescued pup only after it has been handed to the Bondkeepers", async () => {
  const starterQuest = (goals: { id: string; done: boolean }[]) => ({
    ...owner,
    userQuests: [{ questId: TUTORIAL_STARTER_QUEST_ID, completed: 0, endAt: null }],
    questData: [{ id: TUTORIAL_STARTER_QUEST_ID, goals }],
  });
  const throughPup = Object.values(STARTER_QUEST_OBJECTIVES)
    .slice(
      0,
      Object.values(STARTER_QUEST_OBJECTIVES).indexOf(STARTER_QUEST_OBJECTIVES.pup) + 1,
    )
    .map((id) => ({ id, done: true }));
  owner = starterQuest(throughPup);
  const carrying = renderAcquisition({});
  try {
    await carrying.view.findByText(/still at your side/);
    expect(
      carrying.view.queryByRole("button", {
        name: "Confirm Adopt Kuro as your free companion?",
      }),
    ).toBeNull();
    expect(carrying.view.container.querySelector("#tutorial-sanctuary-pup")).toBeNull();
  } finally {
    carrying.queryClient.clear();
    cleanup();
  }

  owner = starterQuest([
    ...throughPup,
    { id: STARTER_QUEST_OBJECTIVES.sanctuary, done: true },
  ]);
  const handedOver = renderAcquisition({});
  try {
    await handedOver.view.findByRole("button", {
      name: "Confirm Adopt Kuro as your free companion?",
    });
    expect(handedOver.view.queryByText(/still at your side/)).toBeNull();
    // The lesson and quest call the rescued companion a pup; the offer must agree.
    const offer = handedOver.view.getByRole("region", {
      name: "Choose your first companion",
    });
    expect(offer.textContent).toContain("The pup you rescued");
    expect(offer.textContent).not.toMatch(/hound/i);

    // Show the free offer with both choices and price additional companions separately.
    expect(offer.textContent).toContain("Design your own");
    expect(offer.textContent).not.toContain("(optional)");
    const choices = offer.querySelector("#tutorial-sanctuary-pup");
    expect(choices?.textContent).toContain("You get one free companion");
    expect(choices?.textContent).not.toContain("additional companion");
    expect(handedOver.view.queryByRole("group", { name: "Species" })).toBeNull();
    expect(handedOver.view.queryByRole("button", { name: "Continue" })).toBeNull();
    // The lesson points at one control at a time: the choice, then the designer's.
    const { container } = handedOver.view;
    const target = () =>
      [...container.querySelectorAll('[id^="tutorial-"]')]
        .map((element) => element.id)
        .filter((id) => id !== "tutorial-pet-acquisition");
    expect(target()).toEqual(["tutorial-sanctuary-pup"]);
    fireEvent.click(handedOver.view.getByRole("button", { name: "Design my own" }));
    expect(target()).toEqual(["tutorial-pet-speciesId"]);
    expect(document.activeElement).toBe(
      handedOver.view.getByRole("heading", { name: /Species/ }),
    );
    const designButton = handedOver.view.getByRole("button", { name: "Design my own" });
    designButton.focus();
    fireEvent.click(designButton);
    expect(document.activeElement).toBe(
      handedOver.view.getByRole("heading", { name: /Species/ }),
    );
    for (const field of [
      "speciesId",
      "paletteIndex",
      "characteristicIndex",
      "auraIndex",
    ]) {
      if (field !== "speciesId") expect(target()).toEqual([`tutorial-pet-${field}`]);
      fireEvent.click(handedOver.view.getAllByRole("radio")[0]!);
      expect(target()).toEqual(["tutorial-pet-continue"]);
      fireEvent.click(handedOver.view.getByRole("button", { name: "Continue" }));
    }
    expect(target()).toEqual(["tutorial-pet-identity"]);
    fireEvent.change(handedOver.view.getByLabelText("Companion name"), {
      target: { value: "Miso" },
    });
    expect(target()).toEqual(["tutorial-pet-identity"]);
    fireEvent.click(handedOver.view.getByRole("radio", { name: "Female" }));
    expect(target()).toEqual(["tutorial-pet-meet"]);
  } finally {
    handedOver.queryClient.clear();
  }
});

it("confirms before the rescued pup spends the free adoption and offers the designer instead", async () => {
  // The real dialog, so the warning and the alternative are what the player sees.
  (Confirm.default as unknown as { mockRestore: () => void }).mockRestore();
  const handedOver = () => ({
    ...owner,
    userQuests: [{ questId: TUTORIAL_STARTER_QUEST_ID, completed: 0, endAt: null }],
    questData: [
      {
        id: TUTORIAL_STARTER_QUEST_ID,
        goals: Object.values(STARTER_QUEST_OBJECTIVES)
          .slice(
            0,
            Object.values(STARTER_QUEST_OBJECTIVES).indexOf(
              STARTER_QUEST_OBJECTIVES.sanctuary,
            ) + 1,
          )
          .map((id) => ({ id, done: true })),
      },
    ],
  });
  owner = handedOver();
  const { view, mutations } = renderAcquisition({});
  const adopt = await view.findByRole("button", { name: "Adopt the pup" });
  adopt.focus();
  fireEvent.click(adopt);
  const dialog = await view.findByRole("dialog", {
    name: "Adopt Kuro as your free companion?",
  });
  expect(dialog.textContent).toContain(
    "This uses your free first companion; you can't get another free one.",
  );
  expect(dialog.textContent).toContain("Or design your own, also free");
  expect(mutations).not.toHaveBeenCalled();

  fireEvent.click(
    within(dialog).getByRole("button", { name: "Design my own instead" }),
  );
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  await view.findByRole("group", { name: "Species" });
  await waitFor(() =>
    expect(document.activeElement).toBe(view.getByRole("heading", { name: /Species/ })),
  );
  expect(mutations).not.toHaveBeenCalled();

  // Confirming adopts the pup under the name the player typed.
  fireEvent.change(view.getByLabelText("Its name"), { target: { value: "Ash" } });
  fireEvent.click(view.getByRole("button", { name: "Adopt the pup" }));
  const confirm = await view.findByRole("dialog", {
    name: "Adopt Ash as your free companion?",
  });
  fireEvent.click(within(confirm).getByRole("button", { name: "Adopt Ash" }));
  await waitFor(() =>
    expect(mutations).toHaveBeenCalledWith(
      "pets.acquirePet",
      expect.objectContaining({ isSanctuaryPup: true, name: "Ash" }),
    ),
  );
});
