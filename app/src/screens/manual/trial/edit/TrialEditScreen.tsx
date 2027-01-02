"use client";

import { ArrowDown, ArrowUp, Crown, Plus, Save, Trash2 } from "lucide-react";
import { nanoid } from "nanoid";
import { useEffect, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  IMG_AVATAR_DEFAULT,
  TRIAL_LEADERBOARD_LIMIT,
  TRIAL_MAX_BOSSES,
  TRIAL_MIN_BOSSES,
  type TrialStatus,
  TrialStatuses,
} from "@/drizzle/constants";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import { RewardFormWrapper } from "@/layout/RewardEditor";
import { showMutationToast } from "@/libs/toast";
import { canChangeContent } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";
import type { ObjectiveRewardType } from "@/validators/rewards";
import {
  emptyTrialLeaderboardRewards,
  emptyTrialReward,
  type TrialBossEntry,
  TrialValidator,
} from "@/validators/trial";

type EditableTrialBoss = TrialBossEntry & { localId: string };

const toDateTimeLocal = (value: Date | string | null | undefined): string => {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

interface TrialEditScreenProps {
  params: { trialid: string };
}

/** Content editor for a single Trial under /manual/trial/edit/[trialid]. */
export function TrialEditScreen({ params }: TrialEditScreenProps) {
  const trialId = params.trialid;
  const utils = api.useUtils();
  const { data: userData } = useUserDataSelector((u) => ({ role: u.role }));
  const canEdit = canChangeContent(userData?.role ?? "USER");

  const { data, isPending } = api.trial.get.useQuery(
    { id: trialId },
    { enabled: canEdit && !!trialId },
  );
  const { data: allAis } = api.profile.getAllAiNames.useQuery(undefined, {
    enabled: canEdit,
  });

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [image, setImage] = useState<string>(IMG_AVATAR_DEFAULT);
  const [status, setStatus] = useState<TrialStatus>("HIDDEN");
  const [startsAtInput, setStartsAtInput] = useState<string>("");
  const [endsAtInput, setEndsAtInput] = useState<string>("");
  const [statScalingPercent, setStatScalingPercent] = useState<number>(10);
  const [tagScalingPercent, setTagScalingPercent] = useState<number>(10);
  const [bosses, setBosses] = useState<EditableTrialBoss[]>([]);
  const [levelReward, setLevelReward] = useState<ObjectiveRewardType>(() =>
    emptyTrialReward(),
  );
  const [completionReward, setCompletionReward] = useState<ObjectiveRewardType>(() =>
    emptyTrialReward(),
  );
  const [leaderboardRewards, setLeaderboardRewards] = useState<ObjectiveRewardType[]>(
    () => emptyTrialLeaderboardRewards(),
  );
  const [activeRankIdx, setActiveRankIdx] = useState<number>(0);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [hydratedId, setHydratedId] = useState<string | null>(null);

  useEffect(() => {
    const entry = data?.trial;
    if (!entry || hydratedId === entry.id) return;
    setName(entry.name);
    setDescription(entry.description);
    setImage(entry.image);
    setStatus(entry.status);
    setStartsAtInput(toDateTimeLocal(entry.startsAt));
    setEndsAtInput(toDateTimeLocal(entry.endsAt));
    setStatScalingPercent(entry.statScalingPercent);
    setTagScalingPercent(entry.tagScalingPercent);
    setBosses(
      entry.bosses.map((boss, idx) => ({
        localId: nanoid(),
        aiId: boss.aiId,
        isFinalBoss: idx === entry.bosses.length - 1,
      })),
    );
    setLevelReward(entry.levelReward ?? emptyTrialReward());
    setCompletionReward(entry.completionReward ?? emptyTrialReward());
    setLeaderboardRewards(
      Array.from(
        { length: TRIAL_LEADERBOARD_LIMIT },
        (_, idx) => entry.leaderboardRewards?.[idx] ?? emptyTrialReward(),
      ),
    );
    setHydratedId(entry.id);
  }, [data, hydratedId]);

  const { mutate: updateTrial, isPending: isSaving } = api.trial.update.useMutation({
    onSuccess: async (res) => {
      showMutationToast(res);
      if (res.success) {
        setValidationError(null);
        await Promise.all([
          utils.trial.get.invalidate({ id: trialId }),
          utils.trial.listAll.invalidate(),
          utils.trial.getActive.invalidate(),
          utils.trial.getHistory.invalidate(),
        ]);
      } else {
        setValidationError(res.message);
      }
    },
    onError: (err) => {
      setValidationError(err.message);
    },
  });

  if (!canEdit) {
    return (
      <ContentBox title="Edit Trial" defaultBackHref="/manual/trial">
        <p className="text-muted-foreground text-sm">
          You do not have permission to edit Trials.
        </p>
      </ContentBox>
    );
  }

  if (isPending || !data?.trial) {
    return (
      <ContentBox title="Edit Trial" defaultBackHref="/manual/trial">
        {isPending ? (
          <Loader explanation="Loading Trial" />
        ) : (
          <p className="text-muted-foreground text-sm">Trial not found.</p>
        )}
      </ContentBox>
    );
  }

  const normalizeFinalBoss = (next: EditableTrialBoss[]): EditableTrialBoss[] =>
    next.map((boss, idx) => ({
      ...boss,
      isFinalBoss: idx === next.length - 1,
    }));

  const addSubBoss = () => {
    const finalBoss = bosses[bosses.length - 1];
    if (bosses.length >= TRIAL_MAX_BOSSES || !finalBoss) return;
    const inserted: EditableTrialBoss = {
      localId: nanoid(),
      aiId: allAis?.[0]?.userId ?? "",
      isFinalBoss: false,
    };
    const next = [...bosses.slice(0, bosses.length - 1), inserted, finalBoss];
    setBosses(normalizeFinalBoss(next));
  };

  const removeSubBoss = (idx: number) => {
    if (bosses.length <= TRIAL_MIN_BOSSES || idx === bosses.length - 1) return;
    const next = bosses.filter((_, i) => i !== idx);
    setBosses(normalizeFinalBoss(next));
  };

  const moveSubBoss = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    // Final boss always stays last.
    if (idx === bosses.length - 1 || target < 0 || target >= bosses.length - 1) {
      return;
    }
    const next = [...bosses];
    const current = next[idx];
    const other = next[target];
    if (!current || !other) return;
    next[idx] = other;
    next[target] = current;
    setBosses(normalizeFinalBoss(next));
  };

  const handleSave = () => {
    const normalized = normalizeFinalBoss(bosses).map(
      ({ localId: _localId, ...boss }) => boss,
    );
    const payload = {
      name,
      description,
      image,
      status,
      startsAt: startsAtInput ? new Date(startsAtInput) : null,
      endsAt: endsAtInput ? new Date(endsAtInput) : null,
      statScalingPercent,
      tagScalingPercent,
      bosses: normalized,
      levelReward,
      completionReward,
      leaderboardRewards,
    };
    const parsed = TrialValidator.safeParse(payload);
    if (!parsed.success) {
      setValidationError(
        parsed.error.issues[0]?.message ?? "Please fix validation errors",
      );
      return;
    }
    setValidationError(null);
    updateTrial({ id: trialId, data: parsed.data });
  };

  return (
    <ContentBox
      title={`Edit Trial: ${name || data.trial.name}`}
      subtitle={`Revision ${data.trial.revision}`}
      defaultBackHref="/manual/trial"
      topRightContent={
        <Button type="button" disabled={isSaving} onClick={handleSave}>
          <Save className="mr-1.5 h-4 w-4" aria-hidden />
          {isSaving ? "Saving..." : "Save Trial"}
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        {validationError && (
          <div
            role="alert"
            className="border-destructive/50 bg-destructive/10 text-destructive rounded-lg border px-3 py-2 text-sm"
          >
            {validationError}
          </div>
        )}

        {/* Core Metadata */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="trial-name">Name</Label>
            <Input
              id="trial-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="trial-status">Status</Label>
            <Select
              value={status}
              onValueChange={(val) => setStatus(val as TrialStatus)}
            >
              <SelectTrigger id="trial-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TrialStatuses.map((opt) => (
                  <SelectItem key={opt} value={opt}>
                    {opt === "ACTIVE"
                      ? "ACTIVE (Current main Trial; demotes prior active)"
                      : opt === "HISTORY"
                        ? "HISTORY (Playable in Trial History)"
                        : "HIDDEN (Retired / Draft)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="trial-description">Description</Label>
            <Textarea
              id="trial-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="trial-image">Artwork URL</Label>
            <Input
              id="trial-image"
              value={image}
              onChange={(e) => setImage(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="trial-starts-at">Start Date (optional)</Label>
            <Input
              id="trial-starts-at"
              type="datetime-local"
              value={startsAtInput}
              onChange={(e) => setStartsAtInput(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="trial-ends-at">End Date (optional)</Label>
            <Input
              id="trial-ends-at"
              type="datetime-local"
              value={endsAtInput}
              onChange={(e) => setEndsAtInput(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="trial-stat-scaling">
              Stat &amp; Pool Increase (% per level above 1)
            </Label>
            <Input
              id="trial-stat-scaling"
              type="number"
              min={0}
              max={500}
              step="0.5"
              value={statScalingPercent}
              onChange={(e) => setStatScalingPercent(Number(e.target.value))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="trial-tag-scaling">
              AI Tag Increase (% per level above 1)
            </Label>
            <Input
              id="trial-tag-scaling"
              type="number"
              min={0}
              max={500}
              step="0.5"
              value={tagScalingPercent}
              onChange={(e) => setTagScalingPercent(Number(e.target.value))}
            />
          </div>
        </div>

        {/* Ordered Boss Roster */}
        <div className="flex flex-col gap-3 rounded-xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold">
                Bosses ({bosses.length - 1} Sub-Bosses + 1 Final Boss)
              </h3>
              <p className="text-muted-foreground text-xs">
                Configure 2–4 sub-bosses followed by the final boss. Existing AI
                transformation chains are automatically preserved and scaled.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={bosses.length >= TRIAL_MAX_BOSSES}
              onClick={addSubBoss}
            >
              <Plus className="mr-1 h-4 w-4" aria-hidden />
              Add Sub-Boss
            </Button>
          </div>

          <div className="flex flex-col gap-2">
            {bosses.map((boss, idx) => {
              const isFinal = idx === bosses.length - 1;
              return (
                <div
                  key={boss.localId}
                  className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5"
                >
                  <Badge variant={isFinal ? "default" : "secondary"}>
                    {isFinal ? (
                      <>
                        <Crown className="mr-1 h-3 w-3" aria-hidden />
                        Final Boss
                      </>
                    ) : (
                      `Sub-Boss ${idx + 1}`
                    )}
                  </Badge>
                  <div className="min-w-[200px] flex-1">
                    <Select
                      value={boss.aiId}
                      onValueChange={(aiId) => {
                        const next = [...bosses];
                        next[idx] = { ...boss, aiId };
                        setBosses(next);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select AI opponent..." />
                      </SelectTrigger>
                      <SelectContent>
                        {(allAis ?? []).map((ai) => (
                          <SelectItem key={ai.userId} value={ai.userId}>
                            {ai.username} (Lv {ai.level})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {!isFinal && (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={idx === 0}
                        onClick={() => moveSubBoss(idx, -1)}
                        aria-label="Move sub-boss up"
                      >
                        <ArrowUp className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={idx >= bosses.length - 2}
                        onClick={() => moveSubBoss(idx, 1)}
                        aria-label="Move sub-boss down"
                      >
                        <ArrowDown className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={bosses.length <= TRIAL_MIN_BOSSES}
                        onClick={() => removeSubBoss(idx)}
                        aria-label="Remove sub-boss"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Shared Per-Level Reward */}
        <div className="flex flex-col gap-3 rounded-xl border p-4">
          <div>
            <h3 className="text-base font-bold">
              Per-Level Reward (Granted for Every Cleared Boss Level)
            </h3>
            <p className="text-muted-foreground text-xs">
              Awarded once for each boss level (1–10) cleared across the Trial.
            </p>
          </div>
          <RewardFormWrapper
            key="trial-level-reward"
            idx={0}
            reward={levelReward}
            rewards={[levelReward]}
            setRewards={(next) => {
              if (next[0]) setLevelReward(next[0]);
            }}
            grouped
          />
        </div>

        {/* Final Trial Completion Reward */}
        <div className="flex flex-col gap-3 rounded-xl border p-4">
          <div>
            <h3 className="text-base font-bold">
              Trial Completion Reward (Granted Once Per Character)
            </h3>
            <p className="text-muted-foreground text-xs">
              Awarded when the player defeats the Final Boss at Level 10 for the first
              time.
            </p>
          </div>
          <RewardFormWrapper
            key="trial-completion-reward"
            idx={0}
            reward={completionReward}
            rewards={[completionReward]}
            setRewards={(next) => {
              if (next[0]) setCompletionReward(next[0]);
            }}
            grouped
          />
        </div>
        {/* Leaderboard Rewards (Rank #1 to #10) */}
        <div className="flex flex-col gap-3 rounded-xl border p-4">
          <div>
            <h3 className="text-base font-bold">
              Leaderboard Rewards (Rank #{activeRankIdx + 1})
            </h3>
            <p className="text-muted-foreground text-xs">
              Configure individual rewards for Top 10 leaderboard positions (1–10).
              Claimable on the Trials page once the Trial&apos;s end date has passed.
            </p>
          </div>
          <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
            {Array.from({ length: TRIAL_LEADERBOARD_LIMIT }, (_, rankIdx) => (
              <Button
                key={rankIdx}
                type="button"
                size="sm"
                variant={rankIdx === activeRankIdx ? "default" : "outline"}
                onClick={() => setActiveRankIdx(rankIdx)}
              >
                #{rankIdx + 1}
              </Button>
            ))}
          </div>
          <RewardFormWrapper
            key={`trial-leaderboard-rank-${activeRankIdx}`}
            idx={activeRankIdx}
            reward={leaderboardRewards[activeRankIdx] ?? emptyTrialReward()}
            rewards={leaderboardRewards}
            setRewards={setLeaderboardRewards}
            grouped
          />
        </div>
      </div>
    </ContentBox>
  );
}
