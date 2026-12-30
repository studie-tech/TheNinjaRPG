import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { RewardChoiceModal } from "@/layout/RewardChoice";
import type { RewardChoiceDisplay } from "@/validators/rewards";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

type Card = RewardChoiceDisplay["cards"][number];
let cards: Card[];
const claim = vi.fn();

beforeEach(() => {
  installBrowserGlobals({ events: ["CustomEvent"] });
  claim.mockClear();
  cards = [
    rewardCard({ name: "Potion", amount: 3, rarity: "EPIC", image: "/potion.webp" }),
    rewardCard({ name: "Kunai", rarity: "COMMON", image: "/kunai.webp" }),
  ];
  mockUserContextValue({ data: { questPartyId: null } } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    quests: {
      getPendingRewardChoices: {
        useQuery: () => ({
          data: [
            {
              questId: "quest",
              questName: "Lost Scroll",
              choiceId: "choice",
              pickCount: 1,
              cards,
            },
          ],
        }),
      },
      claimRewardChoice: { useMutation: () => ({ mutate: claim, isPending: false }) },
    },
  });
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("shows an item's picture, rarity word and quantity", () => {
  const view = render(<RewardChoiceModal />);
  const potion = view.getByRole("button", { name: /Potion/ });
  expect(potion.textContent).toContain("Potion ×3");
  expect(potion.textContent).toContain("Item, Epic");
  expect(potion.textContent).not.toContain("EPIC");
  expect(potion.querySelector('img[src*="potion.webp"]')).toBeTruthy();
  expect(potion.querySelector(".border-violet-500")).toBeTruthy();
  // Pictures that are not square keep their proportions.
  expect(potion.querySelector(".\\[\\&_img\\]\\:object-contain")).toBeTruthy();
  expect(view.getByRole("button", { name: /Kunai/ }).textContent).not.toContain("×");
});

it("marks the chosen card by edge and colour, without a checkmark", () => {
  const view = render(<RewardChoiceModal />);
  const potion = view.getByRole("button", { name: /Potion/ });
  const kunai = view.getByRole("button", { name: /Kunai/ });
  const shape = (card: HTMLElement) => card.querySelectorAll("*").length;
  const plainShape = shape(kunai);
  fireEvent.click(kunai);
  expect(kunai.getAttribute("aria-pressed")).toBe("true");
  expect(kunai.classList.contains("border-ring")).toBe(true);
  expect(potion.classList.contains("border-ring")).toBe(false);
  // Some themes give the ring and every edge one colour, so a filled label marks it too.
  expect(view.getByText("Selected").classList.contains("bg-ring")).toBe(true);
  expect(potion.querySelector(".bg-ring")).toBeNull();
  expect(kunai.querySelector("svg")).toBeNull();
  expect(kunai.textContent).toContain("Selected");
  // Choosing adds nothing to the card but, at most, swaps its last line.
  expect(shape(kunai)).toBeLessThanOrEqual(plainShape);

  fireEvent.click(potion);
  expect(kunai.getAttribute("aria-pressed")).toBe("false");
  expect(kunai.classList.contains("border-ring")).toBe(false);
  fireEvent.click(view.getByRole("button", { name: "Claim Reward" }));
  expect(claim).toHaveBeenCalledWith({
    questId: "quest",
    choiceId: "choice",
    cardIds: ["reward_items:Potion"],
  });
});

it("keeps letter ranks, amounts and rewards without a picture readable", () => {
  cards = [
    rewardCard({ name: "Old Relic", rarity: "RARE", image: null }),
    rewardCard({
      name: "Fireball",
      field: "reward_jutsus",
      rarity: "S",
      image: "/fireball.webp",
    }),
    rewardCard({
      name: "Ryo",
      field: "reward_money",
      contentId: undefined,
      amount: 1500,
    }),
  ];
  const view = render(<RewardChoiceModal />);
  const relic = view.getByRole("button", { name: /Old Relic/ });
  expect(relic.querySelector("img")).toBeNull();
  expect(relic.querySelector("svg")).toBeTruthy();
  expect(relic.textContent).toContain("Item, Rare");
  expect(relic.textContent).not.toContain("Creating");
  const fireball = view.getByRole("button", { name: /Fireball/ });
  expect(fireball.textContent).toContain("Jutsu, S-rank");
  expect(fireball.querySelector(".border-border")).toBeTruthy();
  const ryo = view.getByRole("button", { name: /Ryo/ });
  expect(ryo.textContent).toContain(`${(1500).toLocaleString()} Ryo`);
  expect(ryo.querySelector("svg")).toBeTruthy();
});

const rewardCard = (overrides: Partial<Card> & { name: string }): Card => ({
  id: `reward_items:${overrides.name}`,
  field: "reward_items",
  contentId: overrides.name,
  amount: 1,
  image: null,
  rarity: null,
  description: null,
  unavailableReason: null,
  ...overrides,
});
