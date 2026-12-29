"use client";

import { CircleArrowUp, Info, LockKeyhole, RefreshCw } from "lucide-react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  CLANS_PER_STRUCTURE_LEVEL,
  FACTION_RAID_BOOST_PERCENT,
  VILLAGE_DUTY_MAX_PATROLS,
} from "@/drizzle/constants";
import type { Village, VillageStructure } from "@/drizzle/schema";
import Confirm from "@/layout/Confirm";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import StatusBar from "@/layout/StatusBar";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { isFactionVillage } from "@/libs/war";
import { canAdministrateWars, getContentRole } from "@/utils/permissions";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import {
  calcBankInterest,
  calcStructureUpgrade,
  getAnbuSquadLimit,
  getEffectiveStructureLevel,
  getRaidStructureMultiplier,
  getStructureBonusLevel,
  type StructureAttribute,
} from "@/utils/village";

const Building: React.FC<BuildingProps> = (props) => {
  // Destructure
  const { structure, village, showBar, showUpgrade, now } = props;

  // State
  const { data: userData } = useRequiredUserDataSelector((u) => ({
    userId: u.userId,
    clanId: u.clanId,
    role: getContentRole(u),
    kageId: u.village?.kageId,
  }));

  // Calculate effective level (includes war victory bonus)
  const effectiveLevel = getEffectiveStructureLevel(structure, now);
  const delta = effectiveLevel - structure.level;

  // Blocks
  const TextBlock = (
    <div className="min-w-0 space-y-1 text-xs">
      {getRaidStructureMultiplier(structure) > 1 && (
        <p className="text-green-500">
          Raid bonus: +{FACTION_RAID_BOOST_PERCENT}% benefits until{" "}
          {new Date(structure.raidBoostExpiresAt!).toLocaleString()}
        </p>
      )}
      <div className="flex min-h-7 flex-wrap items-center justify-center gap-1">
        <p className="whitespace-nowrap">
          Lvl. {structure.level}
          {delta > 0 && <span className="text-green-500"> (+{delta})</span>}
          {delta < 0 && <span className="text-red-500"> (−{Math.abs(delta)})</span>}
        </p>{" "}
        {/* A popover opens on tap as well as click; this is the only place the bonuses show. */}
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-7 shrink-0"
              aria-label={`${structure.name} bonuses`}
            >
              <Info className="size-4" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto max-w-72 p-3 text-left text-sm">
            <p className="mb-1 font-semibold">{structure.name}</p>
            {structureRewardEntries(structure, now)}
          </PopoverContent>
        </Popover>
        {userData && userData.kageId === userData.userId && showUpgrade && (
          <UpgradeButton
            structure={structure}
            village={village}
            clanId={userData.clanId}
            now={now}
          />
        )}
        {userData && canAdministrateWars(userData.role) && (
          <RestoreStructureButton
            structureId={structure.id}
            structureName={structure.name}
          />
        )}
      </div>
    </div>
  );
  // Render
  return (
    <div className="relative flex min-w-0 flex-col items-center justify-center text-center">
      {/* Only damaged structures show their health, in a softer colour than danger red.
          The bar overlays the top of the art so damaged tiles keep the grid's row heights. */}
      {showBar && structure.curSp < structure.maxSp && (
        <div className="absolute top-0 left-1/2 z-10 w-2/3 -translate-x-1/2">
          <StatusBar
            key={structure.curSp}
            title=""
            tooltip="Health"
            color="bg-yellow-500"
            current={structure.curSp}
            total={structure.maxSp}
          />
        </div>
      )}
      <div className="grid min-w-0 items-center">
        <Link href={structure.route} className="group block">
          <Image
            className={cn(
              "aspect-square w-full object-contain object-bottom",
              structure.level > 0 ? "hover:opacity-80" : "opacity-30",
            )}
            src={structure.image}
            alt={structure.name}
            width={200}
            height={200}
            loading={props.eager ? "eager" : "lazy"}
            id={`tutorial${structure.route.replace("/", "-")}`}
          />
          <p className="flex min-h-8 items-center justify-center font-bold text-xs leading-tight group-hover:underline">
            {structure.name}
          </p>
        </Link>
        {TextBlock}
      </div>
    </div>
  );
};

export default Building;

const RestoreStructureButton = ({
  structureId,
  structureName,
}: {
  structureId: string;
  structureName: string;
}) => {
  const utils = api.useUtils();

  const { mutate: restorePoints, isPending } =
    api.village.restoreStructurePoints.useMutation({
      onSuccess: async (data) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) {
          await utils.village.get.invalidate();
        }
      },
    });

  return (
    <Confirm
      title="Restore Structure Points"
      proceed_label="Restore"
      proceed_loading_label="Restoring"
      isLoading={isPending}
      disabled={isPending}
      onAccept={() => restorePoints({ structureId })}
      button={
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          aria-label={`Restore ${structureName} points`}
        >
          <RefreshCw
            className={cn("size-4", isPending && "animate-spin")}
            aria-hidden="true"
          />
        </Button>
      }
    >
      <p>Are you sure you want to restore this structure to full health?</p>
      <p>This will set the structure points to maximum.</p>
    </Confirm>
  );
};

const UpgradeButton = ({
  structure,
  village,
  clanId,
  now,
}: {
  structure: VillageStructure;
  village: Village;
  clanId: string | null;
  now?: Date;
}) => {
  const utils = api.useUtils();
  const { data: clanPoints } = useRequiredUserDataSelector((u) => ({
    points: u.clan?.points ?? 0,
  }));
  // Faction villages spend their clan's points, like kage.upgradeStructure
  const usesClanPoints = isFactionVillage(village);

  const { data, isStale } = api.village.get.useQuery({ id: structure.villageId }, {});

  const { mutate: purchase, isPending: isPurchasing } =
    api.kage.upgradeStructure.useMutation({
      onSuccess: async (data, input) => {
        showMutationToast(data, { hideSuccess: true });
        await Promise.all([
          utils.village.get.invalidate({ id: input.villageId }),
          ...(data.success && usesClanPoints
            ? [utils.profile.getUser.invalidate()]
            : []),
        ]);
      },
    });

  const fundsLabel = usesClanPoints ? "clan points" : "village tokens";
  const currentFunds = usesClanPoints
    ? (clanPoints?.points ?? 0)
    : (data?.villageData.tokens ?? 0);
  const { cost, tax, discount, total } = calcStructureUpgrade(
    structure,
    {
      ...village,
      structures: data?.villageData.structures || [],
    },
    now,
  );
  const canAfford =
    total <= currentFunds && (data?.villageData.structureMaintenanceDue ?? 0) === 0;
  const canLevel = structure.level < structure.maxLevel && structure.level !== 0;

  return (
    <div className="inline-flex shrink-0 items-center">
      {(data?.villageData.structureMaintenanceDue ?? 0) > 0 && canLevel && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Link
                href="/townhall#Village%20Mission"
                aria-label={`Pay maintenance to upgrade ${structure.name}`}
                className="inline-flex size-7 items-center justify-center rounded-md text-destructive hover:bg-accent focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
              >
                <LockKeyhole className="size-4" aria-hidden="true" />
              </Link>
            </TooltipTrigger>
            <TooltipContent>
              Pay maintenance in the Town Hall to upgrade.
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
      {!isStale && canAfford && canLevel && (
        <Confirm
          key={total}
          title="Upgrade Structure"
          proceed_label="Upgrade"
          disabled={isPurchasing}
          onAccept={() =>
            purchase({
              structureId: structure.id,
              villageId: structure.villageId,
              clanId: clanId,
              expectedTotal: total,
            })
          }
          button={
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={`Upgrade ${structure.name}`}
              disabled={isPurchasing}
            >
              <CircleArrowUp
                className={cn("size-4", isPurchasing && "animate-spin")}
                aria-hidden="true"
              />
            </Button>
          }
        >
          <p>
            Upgrading this structure will cost a total of {total} {fundsLabel} (base
            cost of {cost} + {tax} population tax - {discount} discounted from town hall
            level).
          </p>
          <p>
            You currently have {currentFunds} {fundsLabel}.
          </p>
          {(() => {
            const bonuses = STRUCTURE_BONUSES.filter(
              (b) => ((structure[b.key] as number) ?? 0) > 0,
            );
            if (bonuses.length === 0) return null;
            const nextLevel = structure.level + 1;
            const cappedUntil =
              structure.temporaryLevelCap != null &&
              getEffectiveStructureLevel({ ...structure, level: nextLevel }, now) <
                nextLevel &&
              structure.temporaryLevelBonusExpiresAt;
            return (
              <div className="mt-2">
                <p className="text-sm font-semibold">
                  {cappedUntil
                    ? `Bonuses take effect when the level cap expires on ${new Date(cappedUntil).toLocaleString()}.`
                    : "Next level provides:"}
                </p>
                <ul className="mt-1 list-inside list-disc text-sm">
                  {bonuses.map((b) => {
                    const perLvl = structure[b.key] as number;
                    const delta =
                      computeBonusValue(b, perLvl, nextLevel) -
                      computeBonusValue(b, perLvl, structure.level);
                    return (
                      <li key={b.key}>
                        +{formatNumber(b, delta)}
                        {b.unit} {b.label}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })()}
        </Confirm>
      )}
    </div>
  );
};

/**
 * Generates an array of reward messages based on the level of a village structure.
 * @param structure - The village structure object.
 * @returns An array of reward messages.
 */
export const structureRewardEntries = (structure: VillageStructure, now?: Date) => {
  const baseLevel = structure.level;
  const effectiveLevel = getEffectiveStructureLevel(structure, now);

  const msgs: string[] = [];
  if (effectiveLevel > 0) {
    for (const bonus of STRUCTURE_BONUSES) {
      const perLvl = (structure[bonus.key] as number) ?? 0;
      if (perLvl <= 0) continue;
      const baseValue = computeBonusValue(bonus, perLvl, baseLevel);
      const bonusLevel = getStructureBonusLevel(bonus.key, structure, effectiveLevel);
      const boostedValue =
        bonus.key === "anbuSquadsPerLvl"
          ? getAnbuSquadLimit(structure, now)
          : computeBonusValue(bonus, perLvl, bonusLevel) *
            getRaidStructureMultiplier(structure);
      const effectiveValue =
        bonus.key === "patrolSlotsPerLvl"
          ? Math.min(VILLAGE_DUTY_MAX_PATROLS, Math.floor(boostedValue))
          : boostedValue;
      const bonusValue = effectiveValue - baseValue;
      const suffix = bonus.unit;
      let valueText = `${formatNumber(bonus, baseValue)}${suffix}`;
      if (bonusValue > 0) {
        valueText += ` (+${formatNumber(bonus, Math.abs(bonusValue))}${suffix})`;
      } else if (bonusValue < 0) {
        valueText += ` (−${formatNumber(bonus, Math.abs(bonusValue))}${suffix})`;
      }
      msgs.push(`${bonus.label}: +${valueText}`);
    }
  }
  if (msgs.length === 0) msgs.push("No rewards for this structure");
  return msgs.map((e) => <p key={`building-reward-${e}`}>{e}</p>);
};

const STRUCTURE_BONUSES: StructureBonus[] = [
  { key: "anbuSquadsPerLvl", label: "Anbu Squads", unit: "" },
  { key: "arenaRewardPerLvl", label: "Arena Rewards", unit: "%" },
  {
    key: "bankInterestPerLvl",
    label: "Bank Interest",
    unit: "%",
    valueAt: (perLvl, level) => calcBankInterest(perLvl * level),
    format: (n) => (Number.isInteger(n) ? `${n}` : n.toFixed(1).replace(/\.0$/, "")),
  },
  { key: "blackDiscountPerLvl", label: "Market Discount", unit: "%" },
  {
    key: "clansPerLvl",
    label: "Clan Slots",
    unit: "",
    scale: CLANS_PER_STRUCTURE_LEVEL,
  },
  { key: "hospitalSpeedupPerLvl", label: "Hospital Speed", unit: "%" },
  { key: "itemDiscountPerLvl", label: "Item Discount", unit: "%" },
  { key: "missionRewardPerLvl", label: "Mission/Errand Rewards", unit: "%" },
  {
    key: "patrolSlotsPerLvl",
    label: "Patrol Slots",
    unit: "",
    valueAt: (perLvl, level) => Math.min(VILLAGE_DUTY_MAX_PATROLS, perLvl * level),
  },
  { key: "ramenDiscountPerLvl", label: "Ramen Discount", unit: "%" },
  { key: "regenIncreasePerLvl", label: "Regen In Village", unit: "%" },
  { key: "sleepRegenPerLvl", label: "Sleep Regen", unit: "%" },
  { key: "structureDiscountPerLvl", label: "Structure Discount", unit: "%" },
  { key: "trainBoostPerLvl", label: "Training Boost", unit: "%" },
  { key: "villageDefencePerLvl", label: "Village Defence", unit: "%" },
];

const formatNumber = (bonus: StructureBonus, n: number) =>
  (bonus.format ?? ((v: number) => `${v}`))(n);

const computeBonusValue = (bonus: StructureBonus, perLvl: number, level: number) =>
  bonus.valueAt ? bonus.valueAt(perLvl, level) : perLvl * level * (bonus.scale ?? 1);

interface BuildingProps {
  structure: VillageStructure;
  village: Village;
  now?: Date;
  showBar?: boolean;
  showUpgrade?: boolean;
  /** Load the first visible row immediately; other tiles load as they approach the viewport. */
  eager?: boolean;
}

interface StructureBonus {
  key: StructureAttribute;
  label: string;
  unit: string;
  scale?: number;
  /**
   * Total displayed value at the given level. Defaults to perLvl * level * scale.
   * Override for non-linear bonuses such as bank interest.
   */
  valueAt?: (perLvl: number, level: number) => number;
  /** Formats a single number for display. Defaults to whole numbers. */
  format?: (n: number) => string;
}
