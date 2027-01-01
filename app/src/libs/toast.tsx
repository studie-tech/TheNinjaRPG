import { Bell, CheckCircle, Gift, XOctagon } from "lucide-react";
import { nanoid } from "nanoid";
import { useEffect, useRef } from "react";
import type { ToastActionElement } from "@/components/ui/toast";
import { ToastAction } from "@/components/ui/toast";
import { remeasureToast, toast } from "@/components/ui/use-toast";
import type { Quest } from "@/drizzle/schema";
import { useBloodlineReward } from "@/hooks/useBloodlineReward";
import Image from "@/layout/Image";
import { LazyParsedHtml } from "@/layout/LazyParsedHtml";
import Link from "@/layout/Link";
import { actionStatusMessage } from "@/libs/actionReadiness";
import { BLOODLINE_SWAP_HREF, describeBloodlineSwap } from "@/libs/bloodline";
import { isWorldFrame } from "@/libs/gameLayouts";
import { masteryRewardLabels } from "@/libs/masteryRewards";
import { haptics } from "@/libs/native";
import {
  CONFETTI_OVERLAY_ID,
  CONFETTI_OVERLAY_Z_INDEX,
  ensureParticleOverlayCanvas,
} from "@/libs/particleOverlay";
import { registerParticlePlugins } from "@/libs/particlePlugins";
import {
  REWARD_CHOICE_NO_DROPS_MESSAGE,
  REWARD_CHOICE_READY_MESSAGE,
} from "@/libs/rewardChoice";
import { getSessionErrorToastId } from "@/libs/trpcSession";
import { countNames } from "@/utils/array";
import { formatAmount } from "@/utils/string";
import type { PostProcessedRewards } from "@/validators/rewards";
import type { UserDeltaResponse } from "@/validators/userCache";
import type { CacheRewardDisplay } from "@/validators/weightedCache";

type FireConfetti = (options: {
  startVelocity: number;
  spread: number;
  ticks: number;
  colors: string[];
  disableForReducedMotion: boolean;
  particleCount: number;
  origin: { x: number; y: number };
}) => Promise<unknown>;

let confettiLoader: Promise<FireConfetti> | null = null;

const loadConfetti = (): Promise<FireConfetti | null> => {
  // Bind to a pre-styled canvas so confetti does not insert a full-screen
  // #confetti host (fullScreen: true), which shifts layout (CLS).
  const canvas = ensureParticleOverlayCanvas(
    CONFETTI_OVERLAY_ID,
    CONFETTI_OVERLAY_Z_INDEX,
  );
  if (!canvas) {
    return Promise.resolve(null);
  }

  confettiLoader ??= (async () => {
    // Dynamically import confetti only in browser. Registration is shared with the
    // particle background so that whichever loads the engine first cannot lock the other
    // out of registering its plugins.
    const [{ confetti }] = await Promise.all([
      import("@tsparticles/confetti"),
      registerParticlePlugins(),
    ]);

    return (await confetti.create(canvas, {
      disableForReducedMotion: true,
    })) as FireConfetti;
  })();
  return confettiLoader;
};

const CONFETTI_DURATION_MS = 1000;
const CONFETTI_COLORS = ["#FFD700", "#FFA500", "#FF6347", "#4169E1", "#32CD32"];
const REWARD_CHOICE_NOTICES = new Set<string>([
  REWARD_CHOICE_READY_MESSAGE,
  REWARD_CHOICE_NO_DROPS_MESSAGE,
]);

/** Schedule the bursts once the particle engine loads, if a canvas is available. */
export const triggerConfetti = async (): Promise<void> => {
  if (isWorldFrame()) return;
  const fire = await loadConfetti();
  if (!fire) {
    return;
  }

  const animationEnd = Date.now() + CONFETTI_DURATION_MS;
  const defaults = {
    startVelocity: 30,
    spread: 360,
    ticks: 60,
    colors: CONFETTI_COLORS,
    disableForReducedMotion: true,
  };

  const randomInRange = (min: number, max: number) => {
    return Math.random() * (max - min) + min;
  };

  const interval = setInterval(() => {
    const timeLeft = animationEnd - Date.now();

    if (timeLeft <= 0 || isWorldFrame()) {
      return clearInterval(interval);
    }

    const particleCount = 50 * (timeLeft / CONFETTI_DURATION_MS);

    // Shoot confetti from left and right sides
    void fire({
      ...defaults,
      particleCount,
      origin: { x: randomInRange(0.1, 0.3), y: Math.random() - 0.2 },
    });
    void fire({
      ...defaults,
      particleCount,
      origin: { x: randomInRange(0.7, 0.9), y: Math.random() - 0.2 },
    });
  }, 250);
};

/**
 * Display mutation outcomes and confirmed, already-consumed announcements.
 * For consumed announcements, call on an accepted response before awaiting recovery.
 * Announcements remain visible even when the main message is the silent "OK".
 */
export const showMutationToast = (
  data: {
    success: boolean;
    message: React.ReactNode;
    /** Recovery committed by the endpoint, retained when a feature customizes its outcome text. */
    actionNotice?: string;
    /** Confirmed feedback that a later profile read cannot redeliver. */
    announcements?: string[];
    title?: string;
    /** Keep an essential heading when compact management notices hide titles. */
    showTitleOnMobile?: boolean;
    action?: ToastActionElement;
    /** A contextual glyph for the compact world notice. */
    icon?: React.ReactNode;
    variant?: "destructive" | "default";
    /** Override the reading time for this notice, in milliseconds. */
    duration?: number;
    /** Stable toast id: repeating the same id replaces the visible toast instead of stacking. */
    id?: string;
  },
  options: { hideSuccess?: boolean; hideError?: boolean } = {},
) => {
  const hasOutcome = data.message && data.message !== "OK";
  // Quiet visual outcomes still confirm the action on devices. Notices and consumed
  // announcements remain deliverable even when the screen owns the normal result.
  if (hasOutcome) void haptics.notify(data.success ? "SUCCESS" : "ERROR");
  // An explicit action, or hospital checkout link, still provides recovery the
  // ordinary local result may not offer.
  const hidesOutcome = data.success
    ? options.hideSuccess
    : options.hideError && data.message !== actionStatusMessage("HOSPITALIZED");
  if (hidesOutcome && !data.action) {
    data = { ...data, message: data.actionNotice ?? "" };
  }
  if (
    data.actionNotice &&
    typeof data.message === "string" &&
    !data.message.includes(data.actionNotice)
  ) {
    data = {
      ...data,
      message:
        data.message && data.message !== "OK"
          ? `${data.message} ${data.actionNotice}`
          : data.actionNotice,
    };
  }
  if (
    !data.success &&
    !data.action &&
    data.message === actionStatusMessage("HOSPITALIZED")
  ) {
    data = {
      ...data,
      action: (
        <ToastAction altText="Go to hospital" asChild>
          <Link href="/hospital" onClick={() => toast.dismiss()}>
            Go to hospital
          </Link>
        </ToastAction>
      ),
    };
  }
  // Only show non-trivial messages
  if (data.message && data.message !== "OK") {
    if (!hasOutcome) void haptics.notify(data.success ? "SUCCESS" : "ERROR");
    const { success } = data;
    const world = isWorldFrame();
    const error = !success || data.variant === "destructive";
    const announcement = data.title === "Notification!";
    const title = data.title ?? (success ? "Success" : "Error");
    const showHeading = !world || (data.title && !announcement);
    const needsTime = error || data.action || typeof data.message !== "string";
    const toastId = toast({
      title: showHeading ? title : <span className="sr-only">{title}</span>,
      classNames: data.showTitleOnMobile ? { title: "block!" } : undefined,
      icon:
        world && !error
          ? (data.icon ??
            (announcement ? <Bell aria-hidden /> : <CheckCircle aria-hidden />))
          : undefined,
      description: data.message,
      duration: data.duration ?? (world && needsTime ? 8000 : undefined),
      id: data.id ?? (success ? undefined : getSessionErrorToastId(data.message)),
      variant: world && error ? "destructive" : (data.variant ?? "default"),
      action:
        data.action ??
        (world ? undefined : dismissAction(success, () => toast.dismiss(toastId))),
    });
  }
  // Deliver consumed feedback before any caller awaits profile reconciliation.
  data.announcements?.forEach((message) => {
    showMutationToast({
      success: true,
      message: (
        <div>
          <LazyParsedHtml html={message} />
        </div>
      ),
      title: "Notification!",
    });
  });
};

/** Offer manual and reconnect retries until the calling effect cleans up. */
export const showRetryToast = (options: {
  message: string;
  altText: string;
  onRetry: () => void;
}) => {
  // A quick failure must not update a toast already animating out.
  const id = nanoid();
  // A dismissed toast can still receive a click during its exit animation.
  let active = true;
  const retry = () => {
    if (active) options.onRetry();
  };
  showMutationToast({
    id,
    duration: Infinity,
    success: false,
    message: options.message,
    action: (
      <ToastAction altText={options.altText} onClick={retry}>
        Retry
      </ToastAction>
    ),
  });
  window.addEventListener("online", retry);
  return () => {
    active = false;
    window.removeEventListener("online", retry);
    toast.dismiss(id);
  };
};

/** Management layouts acknowledge the outcome with a colored button. */
const dismissAction = (success: boolean, dismiss: () => void) => {
  const Icon = success ? CheckCircle : XOctagon;
  return (
    <ToastAction
      altText="OK"
      className={success ? "h-5 bg-green-600 md:h-10" : "h-5 bg-red-600 md:h-10"}
      onClick={dismiss}
    >
      <Icon className="my-4 h-4 w-4 text-white md:h-6 md:w-6" />
    </ToastAction>
  );
};

/** Show a completed NPC conversation once, leaving ordinary intermediate replies quiet. */
export const showOverworldInteractionToast = (data: UserDeltaResponse) => {
  if (data.success && data.resolved && data.userQuest && data.rewards) {
    const { quest } = data.userQuest;
    showRewardToast(
      [
        ...(data.notifications ?? []),
        ...(data.actionNotice ? [data.actionNotice] : []),
        ...(data.announcements ?? []),
      ],
      data.rewards,
      `Finished: ${quest.name}`,
      true,
      quest,
      data.badges,
    );
  } else {
    showMutationToast(data, { hideSuccess: data.message === "Interaction complete" });
  }
};

/**
 * Confirm an unsaved in-form removal with an Undo button that restores it, for removals
 * frequent enough that a confirmation dialog would slow editing down.
 */
export const showUndoToast = (message: string, onUndo: () => void) => {
  showMutationToast({
    success: true,
    title: "Removed",
    message,
    action: (
      <ToastAction
        altText="Undo removal"
        className="h-5 md:h-10"
        onClick={() => {
          onUndo();
          toast.dismiss();
        }}
      >
        Undo
      </ToastAction>
    ),
  });
};

/** The reward adds to history and leaves the equipped bloodline alone. */
const BloodlineHistoryNotice = ({
  names,
  toastId,
}: {
  names: string[];
  toastId: string;
}) => {
  const description = describeBloodlineSwap(useBloodlineReward());
  const previous = useRef(description);
  useEffect(() => {
    if (description === previous.current) return;
    previous.current = description;
    remeasureToast(toastId);
  }, [description, toastId]);
  return (
    <div className="break-words">
      <b>Added to your bloodline history: </b> {names.join(", ")}
      <p>{description}</p>
      <Link
        href={BLOODLINE_SWAP_HREF}
        className="font-semibold underline"
        onNavigate={() => toast.dismiss(toastId)}
      >
        Open bloodline swap
      </Link>
    </div>
  );
};

/**
 * Display earned rewards, including consolation rewards on a failed quest.
 * @param notifications - Objective descriptions and reward-choice notices to show
 * @param rewards - The rewards that were collected
 * @param title - The toast title
 * @param resolved - Whether the quest was resolved, which shows its success description
 * @param quest - The confirmed quest outcome and its completion text
 * @param badges - Badges to show with their images
 * @param cacheRewards - Cache rewards to show
 * @param petRewards - Pets with a link to generate their appearance
 */
export const showRewardToast = (
  notifications: string[],
  rewards: PostProcessedRewards,
  title: string,
  resolved?: boolean,
  quest?: Pick<Quest, "successDescription"> & { failed?: boolean },
  badges?: { id: string; name: string; image: string }[],
  cacheRewards?: CacheRewardDisplay[],
  petRewards?: { id: string; name: string }[],
) => {
  const world = isWorldFrame();
  const bloodlineToastId = rewards.reward_bloodlines.length > 0 ? nanoid() : undefined;
  // A final objective may use the same farewell as the quest completion.
  const objectives =
    resolved && !quest?.failed && quest?.successDescription
      ? notifications.filter((line) => line !== quest.successDescription)
      : notifications;
  // A finished quest combines the story beats and their bonuses in one receipt.
  const firstObjective = objectives.findIndex(
    (line) => !REWARD_CHOICE_NOTICES.has(line),
  );
  const message = (
    <div className="flex flex-col gap-2">
      {petRewards?.map((pet) => (
        <Link
          key={pet.id}
          href={`/profile/pet?petId=${encodeURIComponent(pet.id)}`}
          className="underline"
        >
          Generate {pet.name}'s appearance
        </Link>
      ))}
      {quest?.failed && <b>Quest failed</b>}
      {objectives.length > 0 && (
        <div className="flex flex-col gap-2">
          {objectives.map((description, notificationIndex) =>
            REWARD_CHOICE_NOTICES.has(description) ? (
              <p
                key={`reward-choice-notice-${notificationIndex}-${description.slice(0, 20)}`}
              >
                {description}
              </p>
            ) : (
              <div
                key={`objective-success-${notificationIndex}-${description.slice(0, 20)}`}
              >
                {!quest?.failed &&
                  (!resolved || notificationIndex === firstObjective) && (
                    <>
                      <b>Objective complete</b>
                      <br />
                    </>
                  )}
                <i>
                  <LazyParsedHtml html={description} />
                </i>
              </div>
            ),
          )}
        </div>
      )}
      {resolved && quest?.successDescription && (
        <div>
          <b>Quest Completed:</b>
          <br />
          <i>
            <LazyParsedHtml html={quest.successDescription} />
          </i>
        </div>
      )}
      <div className="flex flex-row items-center">
        <div className="reward-values flex grow basis-2/3 flex-col">
          {rewards.reward_money > 0 && (
            <span className="whitespace-nowrap">
              {world ? (
                "+"
              ) : (
                <>
                  <b>Money:</b>{" "}
                </>
              )}
              {formatAmount(rewards.reward_money)} ryo
            </span>
          )}
          {rewards.reward_seichi_silver > 0 && (
            <span className="whitespace-nowrap">
              <b>Seichi Silver:</b> {formatAmount(rewards.reward_seichi_silver)}
            </span>
          )}
          {rewards.reward_clanpoints > 0 && (
            <span className="whitespace-nowrap">
              <b>Clan points:</b> {formatAmount(rewards.reward_clanpoints)}
            </span>
          )}
          {rewards.reward_anbupoints > 0 && (
            <span className="whitespace-nowrap">
              <b>Anbu points:</b> {formatAmount(rewards.reward_anbupoints)}
            </span>
          )}
          {(rewards.reward_pet_experience ?? 0) > 0 && (
            <p>
              <b>{formatAmount(rewards.reward_pet_experience ?? 0)} pet XP</b> if your
              active companion was ready for battle.
            </p>
          )}
          {rewards.reward_exp > 0 && (
            <span className="whitespace-nowrap">
              {world ? (
                `+${formatAmount(rewards.reward_exp)} XP`
              ) : (
                <>
                  <b>Experience:</b> {formatAmount(rewards.reward_exp)}
                </>
              )}
            </span>
          )}
          {rewards.reward_tokens > 0 && (
            <span className="whitespace-nowrap">
              <b>Village tokens:</b> {formatAmount(rewards.reward_tokens)}
            </span>
          )}
          {rewards.reward_prestige > 0 && (
            <span className="whitespace-nowrap">
              <b>Village prestige:</b> {formatAmount(rewards.reward_prestige)}
            </span>
          )}
          {rewards.reward_reputation > 0 && (
            <span className="whitespace-nowrap">
              <b>Reputation points:</b> {formatAmount(rewards.reward_reputation)}
            </span>
          )}
          {rewards.reward_skillpoints > 0 && (
            <span className="whitespace-nowrap">
              <b>Skill points:</b> {formatAmount(rewards.reward_skillpoints)}
            </span>
          )}
          {rewards.reward_medical_experience > 0 && (
            <span className="whitespace-nowrap">
              <b>Medical experience:</b>{" "}
              {formatAmount(rewards.reward_medical_experience)}
            </span>
          )}
          {rewards.reward_hunting_experience > 0 && (
            <span className="whitespace-nowrap">
              <b>Hunting experience:</b>{" "}
              {formatAmount(rewards.reward_hunting_experience)}
            </span>
          )}
          {rewards.reward_crafting_experience > 0 && (
            <span className="whitespace-nowrap">
              <b>Crafting experience:</b>{" "}
              {formatAmount(rewards.reward_crafting_experience)}
            </span>
          )}
          {rewards.reward_gathering_experience > 0 && (
            <span className="whitespace-nowrap">
              <b>Gathering experience:</b>{" "}
              {formatAmount(rewards.reward_gathering_experience)}
            </span>
          )}
          {masteryRewardLabels(rewards).map((label) => (
            <span key={label} className="whitespace-nowrap">
              {label}
            </span>
          ))}
          {rewards.reward_jutsus.length > 0 && (
            <span className="break-words">
              <b>Jutsus: </b> {rewards.reward_jutsus.join(", ")}
            </span>
          )}
          {rewards.reward_titles.length > 0 && (
            <div>
              <b>Titles: </b>
              {rewards.reward_titles.join(", ")}
            </div>
          )}
          {rewards.reward_badges.length > 0 && (
            <span className="break-words">
              <b>Badges: </b> {rewards.reward_badges.join(", ")}
            </span>
          )}
          {bloodlineToastId && (
            <BloodlineHistoryNotice
              names={rewards.reward_bloodlines}
              toastId={bloodlineToastId}
            />
          )}
          {rewards.reward_sage_modes.length > 0 && (
            <span className="break-words">
              <b>Sage Modes: </b> {rewards.reward_sage_modes.join(", ")}
            </span>
          )}
          {rewards.reward_sage_mastery_experience > 0 && (
            <span className="whitespace-nowrap">
              <b>Sage mode experience:</b>{" "}
              {formatAmount(rewards.reward_sage_mastery_experience)}
            </span>
          )}
          {rewards.reward_items.length > 0 && (
            <span className="break-words">
              <b>Items: </b>
              {countNames(rewards.reward_items).join(", ")}
            </span>
          )}
          {cacheRewards?.map((cache, index) => (
            <div key={`cache-${index}`} className="mt-2 text-sm">
              <b>{cache.displayName}</b>
              {cache.items.map((item) => (
                <p key={item.name}>
                  {item.name}: {item.chance.toFixed(2)}% chance per opening
                </p>
              ))}
            </div>
          ))}
          {rewards.reward_war_damage > 0 && (
            <span className="whitespace-nowrap">
              <b>War damage to enemy:</b> {formatAmount(rewards.reward_war_damage)}
            </span>
          )}
          {rewards.reward_war_healing > 0 && (
            <span className="whitespace-nowrap">
              <b>War health restored:</b> {formatAmount(rewards.reward_war_healing)}
            </span>
          )}
        </div>
        <div className="flex basis-1/3 flex-col empty:hidden">
          {badges?.map((badge) => (
            <Image
              key={badge.id}
              src={badge.image}
              width={128}
              height={128}
              alt={badge.name}
            />
          ))}
        </div>
      </div>
    </div>
  );
  // Show the toast
  showMutationToast({
    success: !quest?.failed,
    message: message,
    title: title,
    icon: <Gift aria-hidden className="world-reward-icon" />,
    id: bloodlineToastId,
    // Leave time to read the swap details even when the status query retries.
    duration: bloodlineToastId ? 15_000 : undefined,
  });

  // Trigger confetti animation (intentionally not awaited; ignore unavailable canvas)
  if (!quest?.failed) void triggerConfetti().catch(() => undefined);
};
