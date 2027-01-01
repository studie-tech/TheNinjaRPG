"use client";

import { Circle, CircleCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TUTORIAL_GENIN_EXAM_QUEST_ID } from "@/drizzle/constants";
import { useVillageChoices, villageArtSrc } from "@/hooks/villageChoice";
import { DialogueVoice } from "@/layout/DialogueVoice";
import Image from "@/layout/Image";
import Loader from "@/layout/Loader";
import type { useCheckRewards } from "@/layout/Logbook";
import { WideDialog, WideDialogTitle } from "@/layout/TutorialScreens";
import { dialogChoiceContentId } from "@/libs/objectives";
import { cn } from "@/libs/shadui";
import { GENIN_QUEST_OBJECTIVES } from "@/libs/tutorial";

/** One answer of the proctor's village question: the village name and where it leads. */
export type VillageChoiceOption = { text: string; nextObjectiveId?: string | null };

/**
 * The Genin exam's village choice in a wide dialog: each village's art and
 * bloodline's combat focus, and a "Needs shinobi" tag on the quietest one. Villages too
 * busy to take new Genin are left out and named below the cards, so new players fill
 * the quieter villages.
 * Tapping a village picks it and a second tap on Join confirms it for this exam;
 * tapping another village changes the pick. The footer holding Join stays in view at the
 * bottom of the dialog, so the confirmation never needs a scroll. It stacks above the
 * Activity dock, so the lesson's words are shown here instead.
 */
export const VillageChooser: React.FC<{
  options: readonly VillageChoiceOption[];
  isPending: boolean;
  /** Join the village; `onRejected` runs when the server refuses, e.g. once it is full. */
  onChoose: (option: VillageChoiceOption, onRejected: () => void) => void;
  onHide: () => void;
  /** Lemu's words on the choice, which the covered dock cannot show. */
  guide?: React.ReactNode;
}> = ({ options, isPending, onChoose, onHide, guide }) => {
  const [pick, setSelected] = useState<VillageChoiceOption>();
  const cardList = useRef<HTMLUListElement>(null);
  const { data: villages, isPending: isLoading, refetch } = useVillageChoices();
  // While the villages load, "Not yet" is the dialog's only control and takes its opening
  // focus, so a stray Enter would close the choice. Focus moves to the first village once
  // the cards are in; choosing one still asks for confirmation.
  useEffect(() => {
    const list = cardList.current;
    if (isLoading || !list || list.contains(document.activeElement)) return;
    list.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [isLoading]);
  const allChoices = options.map((option) => ({
    option,
    village: villages?.find((entry) => entry.name === option.text),
    lore: VILLAGE_LORE[option.text],
  }));
  const choices = allChoices.filter(({ village }) => !village?.isFull);
  // A capacity refresh can withdraw the selected card while the chooser is open.
  const selected = choices.find(
    ({ option }) =>
      !!pick &&
      option.text === pick.text &&
      option.nextObjectiveId === pick.nextObjectiveId,
  )?.option;
  const fullNames = allChoices
    .filter(({ village }) => village?.isFull)
    .map(({ option }) => option.text);
  const layout =
    CHOICE_LAYOUTS[Math.min(Math.max(choices.length, 1), 5) as ChoiceCount];
  const onRejected = () => {
    setSelected(undefined);
    void refetch();
  };

  return (
    <WideDialog id="tutorial-village-chooser">
      <div className="@container mx-auto flex max-w-[120rem] flex-col gap-3 px-3 pt-4 pb-3 @2xl:gap-4 @2xl:px-4 @2xl:pt-6">
        <header className="flex flex-col gap-1 text-center">
          <WideDialogTitle className="text-2xl font-bold">
            Choose your village
          </WideDialogTitle>
          <p className="text-muted-foreground mx-auto max-w-4xl text-base">
            Your village shapes who fights beside you, the missions you receive and the
            village bloodline you can earn. Joining doesn’t grant a bloodline. You can
            roll for one at the Science Building on Wake Island or buy one with
            reputation points.
          </p>
          {guide && (
            <p className="border-primary/40 bg-primary/5 mx-auto mt-1 max-w-2xl rounded-lg border px-4 py-2 text-base">
              <DialogueVoice line={guide} />
              <b>Lemu:</b> {guide}
            </p>
          )}
        </header>
        {isLoading ? (
          <Loader explanation="Gathering the villages" />
        ) : (
          <ul
            ref={cardList}
            className={cn(
              "mx-auto grid w-full grid-cols-1 gap-2 @2xl:gap-4",
              layout.grid,
            )}
          >
            {choices.map(({ option, village, lore }) => (
              <li key={option.text}>
                <button
                  type="button"
                  id={`tutorial-village-choice-${option.text.toLowerCase()}`}
                  aria-pressed={selected?.text === option.text}
                  disabled={isPending}
                  onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    setSelected(option);
                  }}
                  className={cn(
                    // A single column lays each village out sideways with a thumbnail of
                    // its art, so a phone shows every village at once.
                    "group bg-card hover:border-primary focus-visible:ring-sky-400 focus-visible:ring-offset-background flex h-full w-full flex-row overflow-hidden rounded-xl border-2 text-left shadow-sm transition focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none @2xl:flex-col",
                    selected?.text === option.text &&
                      "border-primary ring-primary ring-2 dark:border-amber-300 dark:ring-amber-300",
                  )}
                >
                  {village?.villageGraphic && (
                    <div
                      className={cn(
                        "relative w-28 shrink-0 overflow-hidden @2xl:aspect-[16/9] @2xl:w-full",
                        layout.art,
                      )}
                    >
                      <Image
                        src={villageArtSrc(village.villageGraphic)}
                        alt={option.text}
                        fill
                        className="object-cover transition group-hover:scale-105"
                      />
                    </div>
                  )}
                  <div className="flex flex-1 flex-col gap-0.5 p-2 @2xl:gap-1 @2xl:p-3">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span
                        className="h-3 w-3 rounded-full border"
                        style={{ backgroundColor: village?.hexColor ?? undefined }}
                        aria-hidden="true"
                      />
                      <span className="text-lg font-bold @2xl:text-xl">
                        {option.text}
                      </span>
                      {selected?.text === option.text ? (
                        <CircleCheck
                          className="ml-auto size-6 text-primary dark:text-amber-300"
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          className="ml-auto size-6 text-muted-foreground"
                          aria-hidden="true"
                        />
                      )}
                      {village?.needsShinobi && (
                        <Badge variant="secondary">Needs shinobi</Badge>
                      )}
                    </div>
                    {lore && (
                      <>
                        <span className="text-muted-foreground text-sm">
                          {lore.title}
                        </span>
                        <span className="text-sm">
                          Bloodline <b>{lore.bloodline}</b>: boosts {lore.damage}{" "}
                          damage; resists {lore.resistance}.
                        </span>
                      </>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!isLoading && fullNames.length > 0 && (
          <p className="text-muted-foreground text-center">
            {listNames(fullNames)} {fullNames.length === 1 ? "isn't" : "aren't"} taking
            new Genin right now: {fullNames.length === 1 ? "it has" : "they have"} the
            most active shinobi, and the other villages need you more.
          </p>
        )}
      </div>
      <footer className="border-primary bg-card @container sticky bottom-0 border-t-2 px-3 py-3 shadow-2xl">
        <div className="mx-auto flex max-w-3xl flex-col gap-2 text-center">
          <p id="village-confirm-title" className="text-base" aria-live="polite">
            {selected ? (
              <>
                Join <b>{selected.text}</b>? Once you confirm, you can’t change your
                choice during the exam.
              </>
            ) : (
              "Select a village to see the Join button. You can change your pick until you join."
            )}
          </p>
          <div className="flex flex-col gap-1 @lg:flex-row-reverse @lg:justify-center @lg:gap-2">
            {selected && (
              <Button
                id="tutorial-village-confirm"
                size="lg"
                decoration="gold"
                className="w-full @lg:w-auto @lg:min-w-60"
                disabled={isPending}
                onClick={() => onChoose(selected, onRejected)}
              >
                {isPending ? "Joining…" : `Join ${selected.text}`}
              </Button>
            )}
            <Button variant="ghost" disabled={isPending} onClick={onHide}>
              Not yet, let me look around
            </Button>
          </div>
        </div>
      </footer>
    </WideDialog>
  );
};

/** The lesson, the proctor and the logbook confirm the same branch on the server. */
export const ExamVillageChooser = ({
  checkRewards,
  ...props
}: Omit<React.ComponentProps<typeof VillageChooser>, "onChoose"> &
  Pick<ReturnType<typeof useCheckRewards>, "checkRewards">) => (
  <VillageChooser
    {...props}
    onChoose={(option, onRejected) =>
      checkRewards(
        {
          questId: TUTORIAL_GENIN_EXAM_QUEST_ID,
          nextObjectiveId: dialogChoiceContentId(
            option.nextObjectiveId ?? undefined,
            GENIN_QUEST_OBJECTIVES.choose,
          ),
        },
        { onSuccess: (data) => data.success || onRejected() },
      )
    }
  />
);

/** Explicit recovery when the proctor or the guided chooser is out of view. */
export const ExamVillageButton = (
  props: Omit<React.ComponentProps<typeof ExamVillageChooser>, "onHide">,
) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" disabled={props.isPending} onClick={() => setOpen(true)}>
        Choose my village
      </Button>
      {open && <ExamVillageChooser {...props} onHide={() => setOpen(false)} />}
    </>
  );
};

/**
 * Card grid per number of open villages: one column on phones, two from @2xl (504px), and
 * from @5xl (768px) a row per count that keeps cards a readable width. The art grows
 * taller as fewer cards share a row, so the row fills the page's height without pushing
 * the details below the fold.
 */
const CHOICE_LAYOUTS: Record<ChoiceCount, { grid: string; art: string }> = {
  1: { grid: "max-w-2xl", art: "" },
  2: { grid: "max-w-[64rem] @2xl:grid-cols-2", art: "@2xl:aspect-[4/3]" },
  3: { grid: "@2xl:grid-cols-2 @5xl:grid-cols-3", art: "@5xl:aspect-[4/3]" },
  4: { grid: "@2xl:grid-cols-2 @7xl:grid-cols-4", art: "@7xl:aspect-[4/3]" },
  5: {
    grid: "@2xl:grid-cols-2 @4xl:grid-cols-3 @7xl:grid-cols-5",
    art: "@7xl:aspect-[3/4]",
  },
};

/** How many village cards a layout is for. */
type ChoiceCount = 1 | 2 | 3 | 4 | 5;

/** Join village names as "A", "A and B" or "A, B and C". */
const listNames = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** Village identity and the elemental focus of its bloodline. */
const VILLAGE_LORE: Record<
  string,
  { title: string; bloodline: string; damage: string; resistance: string }
> = {
  Akikaze: {
    title: "The Hidden Wind Village",
    damage: "wind, earth & dust",
    resistance: "wind",
    bloodline: "Aerathiel (dust)",
  },
  Hyorin: {
    title: "The Hidden Ice Village",
    damage: "water, wind & ice",
    resistance: "wind",
    bloodline: "Hyouga Yui (ice)",
  },
  Akasumi: {
    title: "The Hidden Storm Village",
    damage: "water, lightning & storm",
    resistance: "water",
    bloodline: "Arashima (storm)",
  },
  Shirohana: {
    title: "The Sun Village of the desert",
    damage: "fire, wind & scorch",
    resistance: "fire",
    bloodline: "Taiyo Kami (scorch)",
  },
  Tsukimori: {
    title: "The Moon Forest Village",
    damage: "water, earth & wood",
    resistance: "water",
    bloodline: "Shinseina Ki (wood)",
  },
};
