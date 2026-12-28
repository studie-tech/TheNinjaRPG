"use client";

import type { Chart } from "chart.js";
import { CircleHelp, Leaf, List, Lock } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import type { MasteryType } from "@/drizzle/constants";
import {
  BasicElementName,
  CombatStatNames,
  ELEMENTAL_MASTERY_BOOST,
  ELEMENTAL_MASTERY_CAP,
  getUserCaps,
  MAX_MASTERY_CAP,
  MasteryNames,
  SKILL_TREE_REQUIRED_RANK,
  STEALTH_SENSORY_CAP,
  STEALTH_TRAIN_GAIN_PER_MINUTE,
  TOTAL_MASTERY_CAP,
} from "@/drizzle/constants";
import { useSkillTreeCacheUpdate } from "@/hooks/useSkillTreeCacheUpdate";
import { useUnspentSkillPoints } from "@/hooks/useUnspentSkillPoints";
import { ActivatedSkillsModal } from "@/layout/ActivatedSkillsModal";
import { Bloodright } from "@/layout/Bloodright";
import ContentBox from "@/layout/ContentBox";
import { CovertStatCard } from "@/layout/CovertStatCard";
import ElementImage from "@/layout/ElementImage";
import Loader from "@/layout/Loader";
import NavTabs from "@/layout/NavTabs";
import { QueryError } from "@/layout/QueryError";
import SkillTreeFolderGrid from "@/layout/SkillTreeFolderGrid";
import SkillTreeFolderModal from "@/layout/SkillTreeFolderModal";
import {
  activeTrainedElement,
  getUserElements,
  providedElements,
} from "@/libs/elementalMastery";
import { getMasteryRank, masteryTotal } from "@/libs/masteryProgression";
import { withCappedStats } from "@/libs/profile";
import { hasRequiredRank } from "@/libs/rank";
import { getSageMasteryDisplayRank } from "@/libs/sageMode";
import { getSkillFolderStats } from "@/libs/skillTree";
import { getStealthStatus } from "@/libs/stealth";
import { getEffectiveThemeTextColor } from "@/libs/themePreference";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import { useActiveLayout } from "@/utils/LayoutContext";
import { canAccessHiddenSkillTree, getContentRole } from "@/utils/permissions";
import { capitalizeFirstLetter } from "@/utils/string";
import { useRequiredUserData, useRequiredUserInfo } from "@/utils/UserContext";

// Main StrengthWeaknesses Component
const StrengthWeaknesses: React.FC = () => {
  // Nav tabs
  const tabOptions = ["Stats", "Graphs", "Skills", "Bloodright", "Covert"];

  // State
  type TabOptions = (typeof tabOptions)[number];
  const { data: storedUserData } = useRequiredUserData();
  const [pickedTab, setCurrentTab] = useState<TabOptions | null>(null);
  const unspentSkillPoints = useUnspentSkillPoints();
  // Open on the skill tree while points wait there; spending them keeps the tab open.
  if (pickedTab === null && unspentSkillPoints > 0) setCurrentTab("Skills");
  const currentTab = pickedTab ?? "Graphs";

  // Show rank-capped stats from a copy; the cached user keeps its stored values
  const userData = storedUserData ? withCappedStats(storedUserData) : undefined;

  // Render info button for Stats and Graphs tabs
  const renderInfoButton = () => (
    <Popover>
      <PopoverTrigger>
        <CircleHelp className="h-6 w-6" />
      </PopoverTrigger>
      <PopoverContent>
        <div className="flex flex-col gap-2 text-xs">
          <div>
            <p className="font-bold">Stats Explained</p>
            <p className="italic">
              Your stats influence how strong your character is overall
            </p>
          </div>
          <ul>
            <li>
              <b>Strength:</b> physical strength
            </li>
            <li>
              <b>Intelligence:</b> mental strength
            </li>
            <li>
              <b>Speed:</b> movement speed
            </li>
            <li>
              <b>Willpower:</b> mental resistance
            </li>
          </ul>
          <ul>
            <li>
              <b>Offence:</b> how hard your attacks hit
            </li>
            <li>
              <b>Defence:</b> how well you resist incoming damage
            </li>
          </ul>
          <ul>
            <li>
              <b>Masteries:</b> unlock jutsu, items, and armor. They do not deal damage
              or grant experience.
            </li>
          </ul>
        </div>
      </PopoverContent>
    </Popover>
  );

  if (!userData) return null;

  return (
    <ContentBox
      id="tutorial-strength-weaknesses"
      title="User Stats"
      subtitle="Strengths & Weaknesses"
      topRightContent={
        <div className="my-2 flex flex-wrap items-center gap-3">
          <NavTabs
            id="strength-weaknesses-tabs"
            listClassName="flex-wrap"
            current={currentTab}
            options={tabOptions}
            setValue={setCurrentTab}
            counts={{ Skills: unspentSkillPoints }}
            countLabel="unspent skill points"
          />
          {(currentTab === "Stats" || currentTab === "Graphs") && renderInfoButton()}
        </div>
      }
      initialBreak={true}
    >
      {currentTab === "Stats" && <StatsTab userData={userData} />}
      {currentTab === "Graphs" && <GraphsTab userData={userData} />}
      {currentTab === "Skills" && <SkillsTab userData={userData} />}
      {currentTab === "Bloodright" && <Bloodright />}
      {currentTab === "Covert" && <CovertTab userData={userData} />}
    </ContentBox>
  );
};

// StatsTab Component
interface StatsTabProps {
  userData: NonNullable<UserWithRelations>;
}

export const StatsTab: React.FC<StatsTabProps> = ({ userData }) => {
  const userElements = getUserElements(userData);
  const masteries = userData.effectiveMasteries ?? userData;

  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="space-y-3">
        <div>
          <b>Combat</b>
          <div className="flex flex-row items-center">
            <ElementImage element="offensiveStance" className="mr-1 mb-1 h-6 w-6" />
            Offence: {Number((userData.offence ?? 0).toFixed(2)).toLocaleString()}
          </div>
          <div className="flex flex-row items-center">
            <ElementImage element="defensiveStance" className="mr-1 mb-1 h-6 w-6" />
            Defence: {Number((userData.defence ?? 0).toFixed(2)).toLocaleString()}
          </div>
        </div>
        <div>
          <b>Generals</b>
          <div className="flex flex-row items-center">
            <ElementImage element="Strength" className="mr-1 mb-1 h-6 w-6" />
            Strength: {Number((userData.strength ?? 0).toFixed(2)).toLocaleString()}
          </div>
          <div className="flex flex-row items-center">
            <ElementImage element="Intelligence" className="mr-1 mb-1 h-6 w-6" />
            Intelligence:{" "}
            {Number((userData.intelligence ?? 0).toFixed(2)).toLocaleString()}
          </div>
          <div className="flex flex-row items-center">
            <ElementImage element="Willpower" className="mr-1 mb-1 h-6 w-6" />
            Willpower: {Number((userData.willpower ?? 0).toFixed(2)).toLocaleString()}
          </div>
          <div className="flex flex-row items-center">
            <ElementImage element="Speed" className="mr-1 mb-1 h-6 w-6" />
            Speed: {Number((userData.speed ?? 0).toFixed(2)).toLocaleString()}
          </div>
        </div>
        <div>
          <b>Elemental Proficiency</b>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {userElements.map((element, i) => (
              <div key={`${element}-${i}`} className="flex flex-row pt-1">
                <ElementImage element={element} className="w-6" />
                <p className="pl-2">
                  {element}
                  {activeTrainedElement(userData) === element
                    ? ` (+${ELEMENTAL_MASTERY_BOOST}% damage)`
                    : ""}
                </p>
              </div>
            ))}
          </div>
          {userElements.length === 0 && (
            <>
              <p>- 1st element at Genin</p>
              <p>- 2nd element at Chunin</p>
            </>
          )}
        </div>
      </div>
      <div className="space-y-3">
        <div>
          <b>Masteries</b>
          <p className="text-muted-foreground text-xs">
            Earned total: {masteryTotal(userData).toLocaleString()} /{" "}
            {TOTAL_MASTERY_CAP.toLocaleString()}. Bloodline and Sage Mastery do not
            count toward this total.
          </p>
          {MasteryNames.map((name) => {
            const label = capitalizeFirstLetter(name.replace("Mastery", ""));
            const bonus = masteries[name] - userData[name];
            return (
              <div key={name} className="flex flex-wrap items-center">
                <ElementImage
                  element={label as MasteryType}
                  className="mr-1 mb-1 h-6 w-6"
                />
                {label} ({getMasteryRank(userData, name)}):{" "}
                {Number(userData[name].toFixed(2)).toLocaleString()}
                {bonus !== 0 && (
                  <span
                    className="ml-1 text-muted-foreground"
                    title="Equipment, bloodline and skill modifiers; total used for mastery requirements"
                  >
                    ({bonus > 0 ? "+" : ""}
                    {Number(bonus.toFixed(2)).toLocaleString()})
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <div>
          <b>Sage Mode</b>
          <div className="flex flex-row items-center">
            <Leaf className="mr-1 mb-1 h-6 w-6" />
            Rank:{" "}
            {getSageMasteryDisplayRank(
              userData.sageMasteryExperience ?? 0,
              !!userData.sageModeId,
            )}{" "}
            ({(userData.sageMasteryExperience ?? 0).toLocaleString()} XP)
          </div>
        </div>
      </div>
      <ElementalMasteryProgress userData={userData} />
    </div>
  );
};

// GraphsTab Component
interface GraphsTabProps {
  userData: NonNullable<UserWithRelations>;
}

export const GraphsTab: React.FC<GraphsTabProps> = ({ userData }) => {
  const [chartFailed, setChartFailed] = useState(false);
  const masteryChartRef = useRef<HTMLCanvasElement>(null);
  const combatChartRef = useRef<HTMLCanvasElement>(null);
  const userElements = getUserElements(userData);
  const activeLayout = useActiveLayout();
  const { stats_cap } = getUserCaps(userData.rank);

  useEffect(() => {
    const masteries = userData.effectiveMasteries ?? userData;
    const masteryCtx = masteryChartRef?.current?.getContext("2d");
    const combatCtx = combatChartRef?.current?.getContext("2d");
    if (masteryCtx && combatCtx) {
      let masteryChart: Chart<"radar"> | undefined;
      let combatChart: Chart<"bar"> | undefined;
      let cancelled = false;
      setChartFailed(false);
      void (async () => {
        try {
          const { Chart: ChartJS } = await import("chart.js/auto");
          // A tab, theme or user update can invalidate this draw during the import.
          if (cancelled) return;
          // Mastery distribution
          const chartTextColor = getEffectiveThemeTextColor(activeLayout);
          ChartJS.defaults.color = chartTextColor;
          masteryChart = new ChartJS(masteryCtx, {
            type: "radar",
            options: {
              maintainAspectRatio: false,
              aspectRatio: 1.4,
              responsive: true,
              elements: {
                line: {
                  borderWidth: 3,
                },
              },
              scales: {
                r: {
                  angleLines: { color: "rgba(148, 163, 184, 0.35)", display: true },
                  grid: { color: "rgba(148, 163, 184, 0.25)" },
                  pointLabels: { color: chartTextColor, font: { size: 11 } },
                  ticks: {
                    backdropColor: "rgba(99, 255, 132, 0.0)",
                    color: chartTextColor,
                    maxTicksLimit: 4,
                  },
                  min: 0,
                },
              },
              plugins: {
                legend: {
                  display: false,
                },
              },
            },
            data: {
              labels: MasteryNames.map((stat) =>
                capitalizeFirstLetter(stat.replace("Mastery", "")),
              ),
              datasets: [
                {
                  label: "Value",
                  data: MasteryNames.map((stat) => masteries[stat]),
                  fill: true,
                  backgroundColor: "rgba(255, 99, 132, 0.2)",
                  borderColor: "rgb(255, 99, 132)",
                  pointBackgroundColor: "rgb(255, 99, 132)",
                  pointBorderColor: "#fff",
                  pointHoverBackgroundColor: "#fff",
                  pointHoverBorderColor: "rgb(255, 99, 132)",
                },
              ],
            },
          });
          // Combat stat comparison
          combatChart = new ChartJS(combatCtx, {
            type: "bar",
            options: {
              maintainAspectRatio: false,
              responsive: true,
              indexAxis: "y",
              scales: {
                x: {
                  beginAtZero: true,
                  ticks: { color: chartTextColor, maxTicksLimit: 4 },
                  grid: { color: "rgba(148, 163, 184, 0.16)" },
                },
                y: {
                  ticks: { color: chartTextColor },
                  grid: { display: false },
                },
              },
              plugins: {
                legend: {
                  display: false,
                },
              },
            },
            data: {
              labels: CombatStatNames.map(
                (stat) => stat.charAt(0).toUpperCase() + stat.slice(1),
              ),
              datasets: [
                {
                  label: "Stat",
                  data: CombatStatNames.map((stat) => userData[stat]),
                  backgroundColor: "rgba(75, 192, 192, 0.5)",
                  borderColor: "rgb(75, 192, 192)",
                  borderWidth: 1,
                  borderRadius: 4,
                  maxBarThickness: 24,
                },
              ],
            },
          });
        } catch (error) {
          masteryChart?.destroy();
          combatChart?.destroy();
          masteryChart = undefined;
          combatChart = undefined;
          console.error("Could not load the stat charts", error);
          if (!cancelled) setChartFailed(true);
        }
      })();
      return () => {
        cancelled = true;
        masteryChart?.destroy();
        combatChart?.destroy();
      };
    }
  }, [activeLayout, userData]);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {chartFailed && (
        <p role="alert" className="text-muted-foreground text-sm sm:col-span-2">
          Charts could not be loaded. Select Stats to view your values.
        </p>
      )}
      <section className="min-w-0 rounded-lg border bg-background/40 p-3">
        <h3 className="font-bold">Combat stats</h3>
        <p className="text-muted-foreground text-xs">Offence, Defence and Generals</p>
        <div className="relative my-3 h-64" hidden={chartFailed}>
          <canvas
            ref={combatChartRef}
            id="combatChartRef"
            role="img"
            aria-label="Combat stat comparison"
          />
        </div>
        <p className="mt-3 border-t pt-2 text-muted-foreground text-xs">
          Rank cap: {stats_cap.toLocaleString()} per stat
        </p>
      </section>
      <section className="min-w-0 rounded-lg border bg-background/40 p-3">
        <h3 className="font-bold">Masteries</h3>
        <p className="text-muted-foreground text-xs">
          Includes equipment, bloodline and skill modifiers; does not affect damage
        </p>
        <div className="relative my-3 h-64" hidden={chartFailed}>
          <canvas
            ref={masteryChartRef}
            id="masteryChartRef"
            role="img"
            aria-label="Mastery distribution"
          />
        </div>
        <p className="mt-3 border-t pt-2 text-muted-foreground text-xs">
          Maximum: {MAX_MASTERY_CAP.toLocaleString()} per mastery ·{" "}
          {TOTAL_MASTERY_CAP.toLocaleString()} earned total, excluding Bloodline and
          Sage
        </p>
      </section>
      <p className="text-muted-foreground text-xs sm:col-span-2">
        Chart axes scale to your current stats, rather than the rank cap.
      </p>
      <section className="rounded-lg border bg-background/40 p-3 sm:col-span-2">
        <h3 className="font-bold">Elemental Proficiency</h3>
        <div className="flex flex-wrap gap-4 pt-2">
          {userElements.map((element) => (
            <div key={element} className="flex items-center gap-2 text-sm">
              <ElementImage element={element} className="w-8" />
              <span>
                {element}
                {activeTrainedElement(userData) === element
                  ? ` (+${ELEMENTAL_MASTERY_BOOST}% damage)`
                  : ""}
              </span>
            </div>
          ))}
        </div>
        {userElements.length === 0 && (
          <p className="text-muted-foreground text-sm">
            First element unlocks at Genin; second at Chunin.
          </p>
        )}
        <ElementalMasteryProgress userData={userData} />
      </section>
    </div>
  );
};

const ElementalMasteryProgress = ({ userData }: StatsTabProps) => {
  const userElements = getUserElements(userData);
  const elements = BasicElementName.filter(
    (element) =>
      ((userData.elementalMastery[element] ?? 0) > 0 ||
        userData.currentlyTrainingElement === element) &&
      !(
        (userData.elementalMastery[element] ?? 0) >= ELEMENTAL_MASTERY_CAP &&
        userElements.includes(element)
      ),
  );
  const provided = providedElements(userData);
  if (elements.length === 0) return null;

  return (
    <div className="col-span-2 mt-3 space-y-2 border-t pt-2">
      <b>Elemental Mastery</b>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {elements.map((element) => {
          const progress = userData.elementalMastery[element] ?? 0;
          return (
            <div key={element}>
              <div className="flex items-center gap-2 text-sm">
                <ElementImage element={element} className="h-6 w-6" />
                {element}: {Number(progress.toFixed(2)).toLocaleString()} /{" "}
                {ELEMENTAL_MASTERY_CAP.toLocaleString()}
              </div>
              <Progress
                aria-label={`${element} mastery`}
                value={(progress / ELEMENTAL_MASTERY_CAP) * 100}
                className="my-1 h-2"
              />
              <p className="text-muted-foreground text-xs">
                {provided.includes(element)
                  ? "Provided by innate elements or bloodline"
                  : progress >= ELEMENTAL_MASTERY_CAP
                    ? "Mastered (inactive)"
                    : "Not yet proficient"}
                {userData.currentlyTrainingElement === element ? " · Training" : ""}
              </p>
            </div>
          );
        })}
      </div>
      <p className="text-muted-foreground text-xs">
        Fully master an element and select it in Combat Preferences to use it.
      </p>
    </div>
  );
};

// SkillsTab Component
interface SkillsTabProps {
  userData: NonNullable<UserWithRelations>;
}

export const SkillsTab: React.FC<SkillsTabProps> = ({ userData }) => {
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const includeHidden = canAccessHiddenSkillTree(getContentRole(userData));
  // State for folder UI
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedEffects, setSelectedEffects] = useState<string[]>([]);
  const [isOverviewOpen, setIsOverviewOpen] = useState(false);
  const overviewButtonRef = useRef<HTMLButtonElement>(null);

  const { prepareSkillUpdate, updateSkills } = useSkillTreeCacheUpdate();

  // Skill Tree Queries - only run when this component is mounted
  const catalog = api.skillTree.getAll.useInfiniteQuery(
    { limit: 500 },
    { getNextPageParam: (page) => page.nextCursor },
  );
  // A skill on any page can restrict a choice in the selected folder.
  useEffect(() => {
    if (catalog.hasNextPage && !catalog.isFetching && !catalog.isError)
      void catalog.fetchNextPage();
  }, [
    catalog.hasNextPage,
    catalog.isFetching,
    catalog.isError,
    catalog.data,
    catalog.fetchNextPage,
  ]);

  const skills = api.skillTree.getUserSkills.useQuery();

  const { data: folders } = api.skillTree.getAllFolders.useQuery({
    includeHidden,
  });

  // Skill Tree Mutations
  const { mutate: purchaseSkill, isPending: isPurchasing } =
    api.skillTree.purchaseSkill.useMutation({
      onMutate: () => ({ user: prepareUserUpdate(), skills: prepareSkillUpdate() }),
      onSuccess: async (data, _variables, context) => {
        showMutationToast(data, { hideSuccess: true });
        await Promise.all([
          updateSkills(data, context.skills),
          updateUser(data, { revision: context.user }),
        ]);
      },
    });

  // Skill tree derived data
  const allSkillsData = catalog.data?.pages.flatMap((page) => page.data) ?? [];
  const totalSkillPoints = userData.skillPoints;

  // Get selected folder
  const selectedFolder = folders?.find((f) => f.id === selectedFolderId) ?? null;

  // Handle folder click
  const handleFolderClick = (folderId: string) => {
    setSelectedFolderId(folderId);
    setIsModalOpen(true);
  };

  // Handle folder navigation (from prereq links)
  const handleNavigateToFolder = (folderId: string) => {
    setSelectedFolderId(folderId);
  };

  // Check if user has chunin+ rank to access skill tree
  const hasSkillTreeAccess = hasRequiredRank(userData.rank, SKILL_TREE_REQUIRED_RANK);

  if (!hasSkillTreeAccess) {
    return (
      <div className="py-8 text-center">
        <Lock className="mx-auto mb-4 h-16 w-16" />
        <h3 className="mb-2 font-semibold text-xl">Skill Tree Locked</h3>
        <div className="text-gray-600">
          Reach <Badge variant="secondary">Chunin</Badge> rank to unlock the skill tree
          and start earning skill points!
        </div>
      </div>
    );
  }

  if (catalog.isError)
    return (
      <QueryError
        message="Unable to load skills."
        onRetry={() =>
          void (catalog.isFetchNextPageError
            ? catalog.fetchNextPage()
            : catalog.refetch())
        }
      />
    );
  if (skills.isError && !skills.data)
    return (
      <QueryError
        message="Unable to load your skills."
        onRetry={() => void skills.refetch()}
      />
    );
  if (catalog.isPending || catalog.hasNextPage || !skills.data)
    return <Loader explanation="Loading skills" />;

  const userSkills = skills.data;
  const { activatedSkillCount, usedSkillPoints } = userSkills;

  return (
    <>
      {/* Skill Stats */}
      <div className="mb-6 grid grid-cols-3 gap-4">
        <button
          ref={overviewButtonRef}
          type="button"
          aria-haspopup="dialog"
          onClick={() => setIsOverviewOpen(true)}
          className="relative cursor-pointer rounded-lg border border-green-200 bg-green-50 p-4 text-center transition-all duration-200 hover:border-green-500 hover:shadow-md dark:border-green-800 dark:bg-green-950/30 dark:hover:border-green-500"
        >
          <List
            aria-hidden
            className="absolute top-2 right-2 h-4 w-4 text-green-700 dark:text-green-300"
          />
          <span className="block text-2xl font-bold text-green-600 dark:text-green-400">
            {activatedSkillCount}
          </span>{" "}
          <span className="block text-sm text-green-700 dark:text-green-300">
            {activatedSkillCount === 1 ? "Skill" : "Skills"} Activated
          </span>
        </button>

        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-center dark:border-blue-800 dark:bg-blue-950/30">
          <div className="font-bold text-2xl text-blue-600 dark:text-blue-400">
            {totalSkillPoints}
          </div>
          <div className="text-blue-700 text-sm dark:text-blue-300">
            Total Skill Points
          </div>
        </div>

        <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-4 text-center dark:border-yellow-800 dark:bg-yellow-950/30">
          <div className="font-bold text-2xl text-yellow-600 dark:text-yellow-400">
            {totalSkillPoints - usedSkillPoints}
          </div>
          <div className="text-sm text-yellow-700 dark:text-yellow-300">
            Available SP
          </div>
        </div>
      </div>

      {/* Skill Tree Folder Grid */}
      <div className="mb-6">
        <SkillTreeFolderGrid
          folders={folders ?? []}
          folderStats={getSkillFolderStats(
            folders ?? [],
            allSkillsData,
            userSkills.skills,
          )}
          allSkills={allSkillsData}
          onFolderClick={handleFolderClick}
          selectedEffects={selectedEffects}
          onEffectsChange={setSelectedEffects}
        />
      </div>

      {/* Activated Skills Overview */}
      <ActivatedSkillsModal
        isOpen={isOverviewOpen}
        setIsOpen={setIsOverviewOpen}
        userSkills={userSkills}
        totalSkillPoints={totalSkillPoints}
        returnFocusRef={overviewButtonRef}
      />

      {/* Folder Modal */}
      <SkillTreeFolderModal
        includeHidden={includeHidden}
        isOpen={isModalOpen}
        setIsOpen={setIsModalOpen}
        folder={selectedFolder}
        folders={folders ?? []}
        allSkills={allSkillsData}
        userSkills={userSkills.skills}
        activatedSkillIds={userSkills.activatedSkillIds}
        blockedSkillIds={userSkills.blockedSkillIds}
        userSkillPoints={totalSkillPoints - usedSkillPoints}
        onPurchaseSkill={(skillId) => purchaseSkill({ skillId })}
        onNavigateToFolder={handleNavigateToFolder}
        selectedEffects={selectedEffects}
        isPurchasing={isPurchasing}
      />
    </>
  );
};

// CovertTab Component - For displaying Stealth and Sensory stats
interface CovertTabProps {
  userData: NonNullable<UserWithRelations>;
}

export const CovertTab: React.FC<CovertTabProps> = ({ userData }) => {
  const { timeDiff } = useRequiredUserInfo();

  // Stealth status derived from userData
  const stealthStatus = getStealthStatus(
    userData,
    STEALTH_SENSORY_CAP,
    STEALTH_TRAIN_GAIN_PER_MINUTE,
    timeDiff,
  );

  return (
    <div className="space-y-6">
      <CovertStatCard kind="stealth" status={stealthStatus} />
      <CovertStatCard kind="sensory" status={stealthStatus} />
    </div>
  );
};

export default StrengthWeaknesses;
