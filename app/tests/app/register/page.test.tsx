import { afterEach, expect, it, vi } from "bun:test";
import * as clerk from "@clerk/nextjs";
import * as resolvers from "@hookform/resolvers/zod";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as navigation from "next/navigation";
import { type ComponentProps, type ReactNode, useEffect } from "react";
import * as client from "@/app/_trpc/client";
import * as carousel from "@/components/ui/carousel";
import * as selects from "@/components/ui/select";
import * as characterPreview from "@/layout/CharacterPreview";
import { BOTID_BLOCKED_MESSAGE } from "@/libs/botid";
import {
  hasWithdrawnAdClickFor,
  readStoredAdClick,
  recordAdClickWithdrawn,
  storeAdClick,
} from "@/libs/campaignSource";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { characterFeatureProfiles } from "@/libs/characterSprites/features";
import {
  DEVICE_PLAYED_STORAGE_KEY,
  FIRST_SESSION_REPLAY_STORAGE_KEY,
} from "@/libs/sessionReplay";
import * as toast from "@/libs/toast";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

const { default: RegisterPage } = await import("@/app/[shell]/register/page");

type Outcome = {
  success: boolean;
  message: string;
  isAdClickLinked?: boolean;
  registrationId?: string;
  isFirstAccount?: boolean;
};

const clients: QueryClient[] = [];

/** jsdom has no layout, so the carousel's position cannot be read; the steps staying mounted preserves it. */
const Passthrough = ({ children }: { children?: ReactNode }) => <div>{children}</div>;

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((queryClient) => queryClient.clear());
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

/** Mount the real page with the form valid, so a submit reaches `createCharacter`. */
const mount = (
  createCharacter: (input: object) => Promise<Outcome>,
  initialStep = 3,
  {
    invalidateUser = async () => undefined,
    createAvatar = vi.fn(async () => ({
      success: false,
      message: "Not enough reputation",
    })),
  }: {
    invalidateUser?: () => Promise<void>;
    createAvatar?: () => Promise<object>;
  } = {},
) => {
  const globalOnError = vi.fn();
  const updateUser = vi.fn(async () => true);
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { onError: globalOnError } },
  });
  clients.push(queryClient);
  installBrowserGlobals({ events: [], resizeObserver: true });
  for (const part of ["CarouselContent", "CarouselItem"] as const) {
    vi.spyOn(carousel, part).mockImplementation(Passthrough as never);
  }
  let step = initialStep;
  const carouselApi = {
    selectedScrollSnap: () => step,
    scrollSnapList: () => [0, 1, 2, 3],
    scrollNext: vi.fn(() => {
      step = Math.min(step + 1, 3);
    }),
    on: vi.fn(),
    off: vi.fn(),
  };
  vi.spyOn(carousel, "Carousel").mockImplementation(
    Object.assign(
      ({ children, setApi }: ComponentProps<typeof carousel.Carousel>) => {
        useEffect(() => setApi?.(carouselApi as never), [setApi]);
        return <Passthrough>{children}</Passthrough>;
      },
      { displayName: "TestCarousel" },
    ),
  );
  for (const part of ["CarouselNext", "CarouselPrevious"] as const) {
    vi.spyOn(carousel, part).mockReturnValue(null as never);
  }
  const mutationToast = vi
    .spyOn(toast, "showMutationToast")
    .mockImplementation(() => undefined);
  mutationToast.mockClear();
  vi.spyOn(resolvers, "zodResolver").mockReturnValue((async (values: object) => ({
    values,
    errors: {},
  })) as never);
  vi.spyOn(characterPreview, "CharacterPreview").mockReturnValue(null as never);
  // A Clerk identity that signed up moments ago, alone in this browser.
  vi.spyOn(clerk, "useClerk").mockReturnValue({
    client: { sessions: [{ user: { id: "new-player" } }] },
    user: { createdAt: new Date() },
  } as never);
  vi.spyOn(navigation, "useRouter").mockReturnValue({
    push: vi.fn(),
    replace: vi.fn(),
  } as never);
  mockUserContextValue({
    status: "success",
    isClerkLoaded: true,
    isSignedIn: true,
    userId: "new-player",
    updateUser,
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      profile: { getUser: { invalidate: invalidateUser } },
    }),
    avatar: {
      createAvatar: {
        useMutation: (options: object) =>
          useMutation({ ...options, mutationFn: createAvatar }),
      },
    },
    profile: { getUsername: { useQuery: () => ({ data: undefined }) } },
    gameAsset: {
      getCharacterLibrary: {
        useQuery: () => ({
          data: characterFeatureProfiles.map((id) => ({ id, name: id, hidden: false })),
        }),
      },
    },
    bloodline: { getAll: { useInfiniteQuery: () => ({ data: undefined }) } },
    register: {
      createCharacter: {
        useMutation: (options: object) =>
          useMutation({ ...options, mutationFn: createCharacter }),
      },
    },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RegisterPage />
    </QueryClientProvider>,
  );
  const createButton = view.container.querySelector("#create");
  if (!createButton?.closest("form")) throw new Error("The final step did not render");
  return {
    view,
    createButton,
    form: createButton.closest("form")!,
    globalOnError,
    mutationToast,
    carouselApi,
    createAvatar,
    updateUser,
  };
};

it("advances only one step on an implicit submit without creating the character", async () => {
  const createCharacter = vi.fn(async () => ({ success: true, message: "Created" }));
  const { view, form, carouselApi } = mount(createCharacter, 0);
  await act(async () => {
    fireEvent.change(view.getByLabelText("Select username"), {
      target: { value: "KeyboardNinja" },
    });
  });

  await act(async () => {
    fireEvent.submit(form);
  });
  await waitFor(() => expect(carouselApi.selectedScrollSnap()).toBe(1));
  expect(carouselApi.scrollNext).toHaveBeenCalledTimes(1);
  expect(createCharacter).not.toHaveBeenCalled();

  await act(async () => {
    fireEvent.submit(form);
  });
  expect(carouselApi.selectedScrollSnap()).toBe(2);
  await act(async () => {
    fireEvent.submit(form);
  });
  expect(carouselApi.selectedScrollSnap()).toBe(2);
  expect(createCharacter).not.toHaveBeenCalled();
});

it("does not advance an incomplete identity step on an implicit submit", async () => {
  const createCharacter = vi.fn(async () => ({ success: true, message: "Created" }));
  const { form, carouselApi } = mount(createCharacter, 0);
  await act(async () => {
    fireEvent.submit(form);
  });
  expect(carouselApi.scrollNext).not.toHaveBeenCalled();
  expect(createCharacter).not.toHaveBeenCalled();
});

it("stays on the final step and keeps the server's reason after a rejected submission", async () => {
  const { view, form, createButton, mutationToast } = mount(async () => ({
    success: false,
    message: "Username already taken",
  }));

  fireEvent.submit(form);

  expect((await view.findByRole("alert")).textContent).toBe("Username already taken");
  expect(view.container.querySelector("#create")).toBe(createButton);
  expect(mutationToast).toHaveBeenCalledTimes(1);
});

it("keeps the steps mounted behind the loader while the character is created", async () => {
  let finish: (outcome: Outcome) => void = () => undefined;
  const { view, form, createButton } = mount(
    () =>
      new Promise<Outcome>((resolve) => {
        finish = resolve;
      }),
  );

  fireEvent.submit(form);

  await view.findByText("Creating character...");
  expect(view.container.querySelector("#create")).toBe(createButton);
  expect(form.className).toContain("invisible");

  await act(async () => finish({ success: false, message: "Bloodline not found" }));
  await waitFor(() => expect(view.queryByText("Creating character...")).toBeNull());
  expect(form.className).not.toContain("invisible");
});

it("shows a rejected request on the final step without replacing the global error handler", async () => {
  const { view, form, createButton, globalOnError } = mount(async () => {
    throw new Error(BOTID_BLOCKED_MESSAGE);
  });

  fireEvent.submit(form);

  expect((await view.findByRole("alert")).textContent).toBe(BOTID_BLOCKED_MESSAGE);
  expect(view.container.querySelector("#create")).toBe(createButton);
  expect(globalOnError).toHaveBeenCalledTimes(1);
});

it("does not claim a failure when the outcome of the request is unknown", async () => {
  const { view, form } = mount(async () => {
    throw new TypeError("Failed to fetch");
  });

  fireEvent.submit(form);

  expect((await view.findByRole("alert")).textContent).toContain(
    "We could not confirm whether your character was created",
  );
});

it("clears the reason once a retry succeeds", async () => {
  const outcomes: Outcome[] = [
    { success: false, message: "Username already taken" },
    { success: true, message: "OK" },
  ];
  const { view, form } = mount(async () => outcomes.shift()!);

  fireEvent.submit(form);
  await view.findByRole("alert");

  fireEvent.submit(form);
  await waitFor(() => expect(view.queryByRole("alert")).toBeNull());
});

it("starts the new character's portrait while its profile is still loading", async () => {
  let finishProfile = () => {};
  const invalidateUser = vi.fn(
    () => new Promise<void>((resolve) => (finishProfile = resolve)),
  );
  const { form, createAvatar } = mount(
    async () => ({ success: true, message: "Character created" }),
    3,
    { invalidateUser },
  );

  fireEvent.submit(form);
  await waitFor(() => expect(invalidateUser).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(createAvatar).toHaveBeenCalledTimes(1));
  await act(async () => finishProfile());
  expect(createAvatar).toHaveBeenCalledTimes(1);
});

it("shows the new character's portrait once it is painted, without its reputation charge", async () => {
  const userPatch = {
    avatar: "https://ui0arpl8sm.ufs.sh/f/portrait.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/portrait-thumb.png",
  };
  const { form, updateUser } = mount(
    async () => ({ success: true, message: "Character created" }),
    3,
    {
      createAvatar: async () => ({
        success: true,
        message: "Avatar created",
        userPatch,
        userDelta: { reputationPoints: -1 },
      }),
    },
  );

  fireEvent.submit(form);
  await waitFor(() => expect(updateUser).toHaveBeenCalledWith(userPatch));
  expect(updateUser).toHaveBeenCalledTimes(1);
});

it("marks the background portrait request as handling transport errors", async () => {
  const { form, globalOnError } = mount(
    async () => ({ success: true, message: "Character created" }),
    3,
    {
      createAvatar: async () => {
        throw new TypeError("Failed to fetch");
      },
    },
  );

  fireEvent.submit(form);
  await waitFor(() => expect(globalOnError).toHaveBeenCalledTimes(1));
  expect(globalOnError.mock.calls[0]?.[3]?.meta).toEqual({
    handlesTransportError: true,
  });
});

it("sends the device's ad click and consent, and marks the click linked", async () => {
  const createCharacter = vi.fn(async (_input: object) => ({
    success: true,
    message: "Character created",
    isAdClickLinked: true,
  }));
  const { form } = mount(createCharacter);
  window.tnrConsent = { consent: { marketing: true }, hasResponse: true };
  storeAdClick("Cj0KCQiA-device-click");
  recordAdClickWithdrawn("player-who-declined-before");
  try {
    fireEvent.submit(form);
    await waitFor(() => expect(readStoredAdClick()).toBeUndefined());
    expect(createCharacter.mock.calls[0]?.[0]).toMatchObject({
      marketingConsent: "granted",
      adClickId: "Cj0KCQiA-device-click",
    });
    // A later decline must withdraw the newly linked click again.
    expect(hasWithdrawnAdClickFor("player-who-declined-before")).toBe(false);
  } finally {
    delete window.tnrConsent;
    localStorage.clear();
  }
});

it("claims the tab's first-session replay for a first-time player", async () => {
  const { form } = mount(async () => ({
    success: true,
    message: "Character created",
    registrationId: "new-player",
    isFirstAccount: true,
  }));
  try {
    fireEvent.submit(form);
    await waitFor(() =>
      expect(sessionStorage.getItem(FIRST_SESSION_REPLAY_STORAGE_KEY)).toContain(
        "new-player",
      ),
    );
  } finally {
    sessionStorage.clear();
  }
});

it("claims no replay when a character already played in this browser", async () => {
  const createCharacter = vi.fn(async (_input: object) => ({
    success: true,
    message: "Character created",
    registrationId: "new-player",
    isFirstAccount: true,
  }));
  const { form } = mount(createCharacter);
  localStorage.setItem(DEVICE_PLAYED_STORAGE_KEY, "1");
  try {
    fireEvent.submit(form);
    await waitFor(() => expect(createCharacter).toHaveBeenCalled());
    await act(async () => undefined);
    expect(sessionStorage.getItem(FIRST_SESSION_REPLAY_STORAGE_KEY)).toBeNull();
  } finally {
    localStorage.clear();
    sessionStorage.clear();
  }
});

it("renders named feature pickers and keeps wearable equipment out of creation traits", () => {
  const { view } = mount(async () => ({ success: true, message: "OK" }));
  const pickers = ["Face shape", "Hairstyle", "Facial hair"].map((name) => {
    const label = view.getByText(name);
    const trigger = label
      .closest("[data-slot='form-item'], div")
      ?.querySelector("button[role='combobox']");
    if (!trigger) throw new Error(`${name} has no picker`);
    return trigger.textContent;
  });
  expect(pickers.every(Boolean)).toBe(true);
  expect(view.getByRole("checkbox", { name: "Scar" })).toBeTruthy();
  expect(view.getByRole("checkbox", { name: "Tattoo" })).toBeTruthy();
  expect(view.queryByText("Hat")).toBeNull();
  expect(view.queryByText("Glasses")).toBeNull();
});

it("offers hair, eye and skin colours before physical features", () => {
  const { view } = mount(async () => ({ success: true, message: "Created" }));
  const labels = [
    "Hair color",
    "Eye color",
    "Skin color",
    "Face shape",
    "Hairstyle",
    "Facial hair",
  ];
  const all = Array.from(view.container.querySelectorAll("label")).map(
    (label) => label.textContent,
  );
  expect(all.filter((label) => labels.includes(label ?? ""))).toEqual(labels);
  for (const label of labels) {
    expect(
      view.getByText(label).closest("div")?.querySelector("[role=combobox]"),
    ).toBeTruthy();
  }
});

it("follows gender without offering a separate body override or replacing appearance selections", async () => {
  vi.spyOn(selects, "Select").mockImplementation(
    ({ children, value, onValueChange }) => (
      <select value={value} onChange={(event) => onValueChange?.(event.target.value)}>
        {children}
      </select>
    ),
  );
  vi.spyOn(selects, "SelectTrigger").mockReturnValue(null as never);
  vi.spyOn(selects, "SelectContent").mockImplementation(
    Object.assign(({ children }: { children?: ReactNode }) => <>{children}</>, {
      displayName: "SelectContent",
    }),
  );
  vi.spyOn(selects, "SelectItem").mockImplementation(
    Object.assign(
      ({ children, value }: { children?: ReactNode; value: string }) => (
        <option value={value}>{children}</option>
      ),
      { displayName: "SelectItem" },
    ),
  );
  const { view } = mount(async () => ({ success: true, message: "OK" }));
  const preview = vi.spyOn(characterPreview, "CharacterPreview");
  const current = () => preview.mock.calls.at(-1)![0].user;
  const traits = current().attributes;
  const controls = [...view.container.querySelectorAll("select")];
  const gender = controls.find((select) =>
    [...select.options].some((option) => option.value === "Female"),
  )!;
  expect(view.queryByText("Body style")).toBeNull();
  expect(
    controls.some((select) =>
      [...select.options].some((option) => option.value === "female"),
    ),
  ).toBe(false);
  for (const [value, expected] of [
    ["Female", "female"],
    ["Male", "male"],
    ["Other", "male"],
    ["Female", "female"],
  ] as const) {
    fireEvent.change(gender, { target: { value } });
    await waitFor(() => expect(resolveSpriteAppearance(current()).body).toBe(expected));
    expect(current().attributes).toEqual(traits);
  }
});
