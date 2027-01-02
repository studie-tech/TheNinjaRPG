"use client";

import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Brush,
  Check,
  ChevronRight,
  Eraser,
  Eye,
  Grid2X2,
  History,
  MapPin,
  Maximize2,
  Minimize2,
  MousePointer2,
  Move,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Send,
  Trash2,
  Trees,
  Undo2,
  X,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/number-input";
import {
  PortalContainerContext,
  usePortalContainer,
} from "@/components/ui/portal-container";
import {
  COMBAT_BIOMES,
  isPetTaskQuestType,
  MAP_SECTOR_ID_MAX,
  MAP_SECTOR_ID_MIN,
  SECTOR_MAP_VERSION,
} from "@/drizzle/constants";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { useFullscreenStage } from "@/hooks/useFullscreenStage";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import SectorPreview from "@/layout/SectorPreview";
import {
  type HuntTrail,
  huntingSignProblem,
  previewHuntingSign,
} from "@/libs/hunting/trails";
import type { SectorTool } from "@/libs/rendering/world3d/sectorPreview";
import {
  buildingProblem,
  placeVillageBuildings,
  villageBuildings,
  withVillageBuildings,
} from "@/libs/sector-map/buildings";
import { mergeDecorationAssets } from "@/libs/sector-map/decorations";
import { applyBrush, brushCells, moveAnchor } from "@/libs/sector-map/editing";
import { generateSectorMap } from "@/libs/sector-map/generate";
import { resourcePin, resourcePinProblem } from "@/libs/sector-map/resources";
import { isValidSectorId } from "@/libs/sector-map/sector-ids";
import { mergeTerrainSpecs } from "@/libs/sector-map/terrains";
import {
  type NormalizedSectorMap,
  SECTOR_MAP_ZONES,
  type SectorCoordinate,
} from "@/libs/sector-map/types";
import {
  getSectorTile,
  sectorNeighborDirections,
  validateNormalizedSectorMap,
} from "@/libs/sector-map/validation";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { ResidentOutfit } from "@/screens/manual/ResidentOutfit";
import { canChangeContent } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";
import { characterColors } from "@/validators/characterSprites";
import {
  postResident,
  type VillagePost,
  villagePost,
  villageScenery,
} from "@/validators/encounter";
import { defaultStarterClothing } from "@/validators/spriteWardrobe";

/** Staff workspace for editing the playable sector and its saved revisions. */
export function SectorMapEditorScreen() {
  return (
    <Suspense fallback={<Loader explanation="Loading sector maps" />}>
      <SectorMapEditorContent />
    </Suspense>
  );
}

function SectorMapEditorContent() {
  const params = useSearchParams();
  const { data: user } = useUserDataSelector((profile) => ({
    role: profile.role,
    sector: profile.sector,
  }));
  const requested = Number(params.get("sector") ?? user?.sector);
  const [chosen, setChosen] = useState<number>();
  const sector = chosen ?? (isValidSectorId(requested) ? requested : 0);
  if (!user) return <Loader explanation="Loading account" />;
  return (
    <ContentBox title="Sector Maps" defaultBackHref="/manual/world">
      {canChangeContent(user.role) ? (
        <SectorLoader key={sector} sector={sector} changeSector={setChosen} />
      ) : (
        "You do not have access to edit sector maps."
      )}
    </ContentBox>
  );
}

function SectorLoader({ sector, changeSector }: SectorProps) {
  const versions = api.worldMap.listSectorMaps.useQuery({ sector });
  const village = api.travel.getVillageInSector.useQuery({ sector, isOutlaw: false });
  const assets = api.mapAsset.getAll.useQuery();
  const terrains = api.mapTerrain.getAll.useQuery();
  const decorations = useMemo(
    () => mergeDecorationAssets(assets.data ?? []),
    [assets.data],
  );
  const registry = useMemo(
    () => mergeTerrainSpecs(terrains.data ?? []),
    [terrains.data],
  );
  const [revision, open] = useState<{ id: string; latest: number; view?: number }>();
  const rows = versions.data;
  // Pin the chosen base. Refetching history must never replace a working copy.
  useEffect(() => {
    if (!rows || revision) return;
    const source = rows.find((row) => row.status === "PUBLISHED") ?? rows[0];
    open({ id: source?.id ?? "", latest: rows[0]?.version ?? 0 });
  }, [rows, revision]);
  const saved = api.worldMap.getSectorMapById.useQuery(
    { id: revision?.id ?? "" },
    { enabled: !!revision?.id, staleTime: Infinity },
  );
  const failed = [versions, village, terrains, assets, saved].filter(
    (query) => query.isError && query.data === undefined,
  );
  if (failed.length)
    return (
      <div role="alert">
        Could not load sector {sector}.{" "}
        <Button
          onClick={() => {
            for (const query of failed) void query.refetch();
          }}
        >
          Retry
        </Button>
      </div>
    );
  if (
    !rows ||
    !revision ||
    village.isPending ||
    !terrains.data ||
    !assets.data ||
    (revision.id && !saved.data)
  )
    return <Loader explanation={`Opening sector ${sector}`} />;
  return (
    <Workspace
      key={revision.view ?? 0}
      sector={sector}
      changeSector={changeSector}
      versions={rows}
      initial={saved.data?.normalizedJson}
      version={saved.data?.version ?? 0}
      latest={revision.latest}
      open={(id) =>
        open({ id, latest: rows[0]?.version ?? 0, view: (revision.view ?? 0) + 1 })
      }
      village={village.data}
      decorations={decorations}
      registry={registry}
    />
  );
}

const tools = [
  {
    key: "inspect",
    name: "Inspect",
    icon: MousePointer2,
    hint: "Select a hex · Drag to orbit",
  },
  { key: "paint", name: "Terrain", icon: Brush, hint: "Drag to paint" },
  { key: "place", name: "Scenery", icon: Trees, hint: "Click or drag to plant" },
  { key: "erase", name: "Erase", icon: Eraser, hint: "Drag to clear scenery" },
] as const;
const field =
  "h-9 w-full min-w-0 rounded-md border border-white/15 bg-[#0e1b2b] px-2 text-sm text-slate-50 outline-none focus:border-[#ffcd80]";
const control =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-2 font-semibold text-sm transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-300 disabled:opacity-50 disabled:pointer-events-none aria-pressed:bg-[#ffd28d] aria-pressed:text-[#281907] [&_svg]:size-4.5";
const label = "text-xs font-bold uppercase tracking-widest text-slate-400";
const pretty = (s: string) => s.replace(/[._-]/g, " ");

/** Terrain and village edits share one undo history and one publication boundary. */
function Workspace({
  sector,
  changeSector,
  versions: revisions,
  open,
  initial,
  version,
  latest,
  village,
  decorations,
  registry,
}: WorkspaceProps) {
  const utils = api.useUtils();
  const parentPortal = usePortalContainer();
  const { setStageElement, element, isFullscreen, toggle } = useFullscreenStage(true);
  const [preview, compare] = useState<string>();
  const reference = api.worldMap.getSectorMapById.useQuery(
    { id: preview ?? "" },
    { enabled: !!preview, staleTime: Infinity },
  );
  const { updateUser, prepareUserUpdate } = useUserDataSelector(
    (profile) => profile.role,
  );
  const [base, setBase] = useState(() => ({
    map: withVillageBuildings(
      initial ?? generateSectorMap(sector, !!village),
      village?.structures ?? [],
    ),
    version,
    latest,
  }));
  const [name, setName] = useState(base.map.name);
  const [timeline, setTimeline] = useState(() => ({
    past: [] as NormalizedSectorMap[],
    map: base.map,
    future: [] as NormalizedSectorMap[],
  }));
  const { map, past, future } = timeline;
  const displayMap = reference.data?.normalizedJson ?? map;
  const structures = useMemo(
    () => village && placeVillageBuildings(village.structures, displayMap),
    [village, displayMap],
  );
  const [checked, markChecked] = useState<{
    map: NormalizedSectorMap;
    problem?: string;
  }>();
  const postProblem = checked?.map === map ? checked.problem : undefined;
  const [facings, onFacings] = useState(() => new Map<string, number>());
  const dirty = map !== base.map || name !== base.map.name;
  const guard = useUnsavedChangesGuard(dirty);
  const [tool, setTool] = useState<SectorTool>("inspect");
  const [history, setHistory] = useState(false);
  const [grid, setGrid] = useState(false);
  const [wide, setWide] = useState(false);
  const [ground, setGround] = useState("ground");
  const [asset, setAsset] = useState("tree.green.round");

  const [selected, select] = useState<SectorCoordinate>();
  const huntingSign = useHuntingSign();
  const [hover, onHover] = useState<SectorCoordinate>();
  const [moving, move] = useState<MoveTarget>();
  const [confirm, setConfirm] = useState<Confirmation>();
  const [error, setError] = useState("");
  // History is newest first. Publication can commit before older rows are archived.
  const live = revisions.find((row) => row.status === "PUBLISHED");
  const versions = useMemo(
    () =>
      revisions.map((row) =>
        row.status === "PUBLISHED" && row.version !== live?.version
          ? { ...row, status: "ARCHIVED" as const }
          : row,
      ),
    [revisions, live],
  );
  const current = versions.find((row) => row.version === base.version);
  const validation = useMemo(() => {
    const result = validateNormalizedSectorMap(map, registry);
    const problem =
      result.success && (resourcePinProblem(map) ?? huntingSignProblem(map));
    return problem ? { success: false, errors: [problem] } : result;
  }, [map, registry]);

  const terrain = registry.get(ground);
  const refresh = () => utils.worldMap.listSectorMaps.invalidate({ sector });
  const refreshWorld = () => {
    const windows = utils.worldMap.getPackedSectorWindow;
    return Promise.all([
      // Published moves also freeze the starting layout on revisions without a snapshot.
      utils.worldMap.getSectorMapById.invalidate(),
      utils.travel.getSectorData.invalidate(),
      utils.travel.getSectorVillage.invalidate({ sector }),
      utils.travel.getVillageInSector.invalidate({ sector, isOutlaw: false }),
      // Invalidation alone reuses a first read that started before publication.
      windows.cancel().then(() => windows.invalidate()),
      // Never reuse a warm-up still in flight against the previous publication.
      utils.worldMap.getPackedSectorEntries.reset(),
      utils.worldMap.encounterPosts.invalidate(),
      // Field claims include the published map ID, even when their tiles stay put.
      utils.gathering.sources.reset({ sector }),
      utils.hunting.getTrails.reset({ sector }),
    ]);
  };
  const save = api.worldMap.saveSectorMap.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (data, input, revision) => {
      setConfirm(undefined);
      if (data.success && "version" in data) {
        const savedMap = { ...map, name: input.map.name };
        setBase({ map: savedMap, version: data.version, latest: data.version });
        setName(input.map.name);
        setTimeline({ ...timeline, map: savedMap });
        if (data.userDelta.village) await updateUser(data, { revision });
        showMutationToast(data);
      } else setError(data.message);
      await Promise.all([refresh(), data.success && input.publish && refreshWorld()]);
    },
    onError: async (_error, input) => {
      setConfirm(undefined);
      setError("Save could not be confirmed. Check History before trying again.");
      // Publication can commit before archiving or logging fails.
      await Promise.all([refresh(), input.publish && refreshWorld()]);
    },
  });
  const archive = api.worldMap.archiveSectorMap.useMutation({
    onSuccess: async (data) => {
      setConfirm(undefined);
      showMutationToast(data);
      await refresh();
    },
  });
  const busy = save.isPending || archive.isPending;
  const invalid = busy || !name.trim() || !validation.success;
  const commit = (next: NormalizedSectorMap) => {
    if (next === map || busy) return;
    setTimeline({ past: [...past.slice(-49), map], map: next, future: [] });
    setError("");
  };
  const choose = (next: SectorTool, target?: MoveTarget) => {
    compare(undefined);
    setHistory(false);
    setTool(next);
    move(target);
    setError("");
  };
  const step = (redo: boolean) => {
    const next = redo ? future[0] : past.at(-1);
    if (!next || busy || preview) return;
    choose("inspect");
    setTimeline(
      redo
        ? { past: [...past, map], map: next, future: future.slice(1) }
        : { past: past.slice(0, -1), map: next, future: [map, ...future] },
    );
  };
  const blocksShortcut = (event: KeyboardEvent) =>
    !!confirm ||
    (event.target instanceof Element &&
      !!event.target.closest("input,textarea,select,[contenteditable]")) ||
    // The editor can be inside a dialog. Only layers above it own the keyboard.
    Array.from(
      document.querySelectorAll(
        ":is([role=dialog],[role=alertdialog],[role=listbox],[role=menu])[data-state=open]",
      ),
    ).some((layer) => !layer.contains(element));
  useEscapeKey((event) => {
    if (blocksShortcut(event)) return false;
    choose("inspect");
    return true;
  }, !!moving);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "z" &&
        !event.defaultPrevented &&
        !blocksShortcut(event)
      ) {
        event.preventDefault();
        step(event.shiftKey);
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  const stroke = (path: SectorCoordinate[]) => {
    const cell = path.at(-1);
    if (!cell || busy || preview) return;
    setHistory(false);
    setError("");
    select(cell);
    if (tool === "inspect") return;
    if (tool === "move" && moving) {
      if (moving.kind === "structure") {
        const next = {
          ...map,
          buildings: map.buildings?.map((b) =>
            b.id === moving.key ? { ...b, ...cell } : b,
          ),
        };
        const problem = buildingProblem(
          next,
          villageBuildings(village?.structures ?? []),
          village?.type,
        );
        if (problem) {
          setError(problem);
          return;
        }
        commit(next);
      } else if (moving.kind === "anchor") commit(moveAnchor(map, moving.key, cell));
      else
        commit({
          ...map,
          objects: map.objects.map((item) =>
            item.id === moving.key ? { ...item, ...cell } : item,
          ),
        });
      choose("inspect");
      return;
    }
    const cells = brushCells(map, path, wide && tool !== "place");
    if (tool === "paint" && terrain) commit(applyBrush(map, cells, { tool, terrain }));
    if (tool === "place") commit(applyBrush(map, cells, { tool, asset }));
    if (tool === "erase") commit(applyBrush(map, cells, { tool }));
  };
  const persist = (publish: boolean) =>
    save.mutate({
      map: { ...map, formatVersion: SECTOR_MAP_VERSION, name: name.trim() },
      latestVersion: base.latest,
      publish,
    });
  const cursor = hover ?? selected;
  return (
    <div
      ref={setStageElement}
      className={cn(
        "@container",
        isFullscreen &&
          "fixed inset-0 z-[100] h-dvh w-screen overflow-y-auto bg-[#101d2c]",
      )}
    >
      <PortalContainerContext.Provider
        value={isFullscreen ? element : (parentPortal ?? null)}
      >
        {guard.dialog}
        <div className="overflow-hidden rounded-xl border border-[#42526a] bg-[#19283b] text-slate-100 [color-scheme:dark]">
          <fieldset
            disabled={busy || !!preview}
            className="flex min-w-0 flex-wrap items-center gap-2 border-b border-white/10 p-2.5"
          >
            <form
              className="flex items-center gap-1"
              onSubmit={(event) => {
                event.preventDefault();
                const next = Number(new FormData(event.currentTarget).get("sector"));
                event.currentTarget.reset();
                if (isValidSectorId(next) && next !== sector)
                  guard.confirmDiscard(() => changeSector(next));
              }}
            >
              <label
                htmlFor="sector-editor-id"
                className="flex items-center gap-2 pl-1 text-sm font-medium text-slate-300"
              >
                Sector
                <NumberInput
                  id="sector-editor-id"
                  name="sector"
                  required
                  defaultValue={sector}
                  min={MAP_SECTOR_ID_MIN}
                  max={MAP_SECTOR_ID_MAX}
                  className={cn(field, "w-[6rem]")}
                />
              </label>
              <button
                type="submit"
                className={control}
                aria-label="Open sector"
                title="Open sector"
              >
                <ArrowRight />
              </button>
            </form>
            <input
              aria-label="Map name"
              maxLength={191}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={cn(field, "max-w-80 flex-1 basis-24")}
            />
            <span className="mr-auto px-1 text-sm font-medium text-amber-200">
              {dirty
                ? "Unsaved"
                : base.version
                  ? `${current?.status === "PUBLISHED" ? "Live" : current?.status === "ARCHIVED" ? "Archived" : "Draft"} v${base.version}`
                  : "New"}
            </span>
            <button
              type="button"
              className={control}
              aria-pressed={history}
              onClick={() => {
                choose("inspect");
                setHistory(!history);
              }}
            >
              <History />
              History
            </button>
            <button
              type="button"
              disabled={
                invalid ||
                (!dirty && base.version > 0 && current?.status !== "ARCHIVED")
              }
              className={cn(control, "border border-white/20")}
              onClick={() => persist(false)}
            >
              <Save />
              Save draft
            </button>
            <button
              type="button"
              disabled={
                invalid ||
                !!postProblem ||
                (map.anchors.some((a) => a.post) && checked?.map !== map) ||
                (!dirty && current?.status === "PUBLISHED")
              }
              className={cn(
                control,
                "bg-[#ffd28d] px-3 text-[#281907] hover:bg-[#ffdfaa]",
              )}
              onClick={() => setConfirm({ kind: "publish" })}
            >
              <Send />
              Publish
            </button>
          </fieldset>
          {(error || validation.errors[0] || postProblem) && (
            <div role="alert" className="bg-red-950 p-2 text-red-100">
              {error || validation.errors[0] || postProblem}
            </div>
          )}
          <div className="grid @min-[600px]:grid-cols-[minmax(0,1fr)_16rem]">
            <div className="flex min-w-0 flex-col bg-[#101d2c]">
              <div className="flex flex-wrap items-center gap-1 border-b border-white/10 bg-[#132134] p-2">
                {tools.map(({ key, name, icon: Icon }) => (
                  <button
                    type="button"
                    key={key}
                    className={cn(
                      control,
                      "flex-1 flex-col gap-1 px-1 py-1 @min-[438px]:flex-none @min-[438px]:flex-row @min-[438px]:px-2",
                    )}
                    aria-pressed={!history && tool === key}
                    onClick={() => choose(key)}
                  >
                    <Icon />
                    <span className="text-xs @min-[438px]:text-sm">{name}</span>
                  </button>
                ))}
                <div className="ml-auto flex gap-1 border-l border-white/10 pl-1">
                  <button
                    className={control}
                    type="button"
                    title="Hex grid"
                    aria-label="Hex grid"
                    aria-pressed={grid}
                    onClick={() => setGrid(!grid)}
                  >
                    <Grid2X2 />
                  </button>
                  <button
                    className={control}
                    type="button"
                    title="Undo"
                    aria-label="Undo"
                    disabled={!!preview || !past.length || busy}
                    onClick={() => step(false)}
                  >
                    <Undo2 />
                  </button>
                  <button
                    className={control}
                    type="button"
                    title="Redo"
                    aria-label="Redo"
                    disabled={!!preview || !future.length || busy}
                    onClick={() => step(true)}
                  >
                    <Redo2 />
                  </button>
                  <button
                    type="button"
                    className={control}
                    aria-label={isFullscreen ? "Exit full window" : "Full window"}
                    title={isFullscreen ? "Exit full window" : "Full window"}
                    onClick={toggle}
                  >
                    {isFullscreen ? <Minimize2 /> : <Maximize2 />}
                  </button>
                </div>
              </div>
              <div
                className={cn(
                  "relative h-[clamp(235px,34dvh,390px)]",
                  isFullscreen
                    ? "h-[47dvh] @min-[600px]:h-[calc(100dvh-10rem)]"
                    : "@min-[600px]:h-[clamp(340px,53dvh,580px)]",
                )}
              >
                <SectorPreview
                  map={displayMap}
                  sector={sector}
                  decorationAssets={decorations}
                  terrainRegistry={registry}
                  structures={structures ?? undefined}
                  villageType={village?.type ?? null}
                  editing={{
                    tool,
                    grid,
                    wide: wide && (tool === "paint" || tool === "erase"),
                    selected: preview ? undefined : selected,
                    onStroke: stroke,
                    onFacings,
                    onPostCheck: (map, problem) => markChecked({ map, problem }),
                    onHover,
                  }}
                />
                {preview && (
                  <button
                    type="button"
                    className={cn(
                      control,
                      "absolute top-3 left-3 bg-[#101d2c] px-3 text-amber-200 shadow-lg hover:bg-slate-800",
                    )}
                    onClick={() => compare(undefined)}
                  >
                    <Eye />
                    {reference.data
                      ? `Viewing v${reference.data.version}`
                      : reference.isError
                        ? "Preview unavailable"
                        : "Loading preview…"}
                    <X />
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/10 px-3 py-2 text-xs text-slate-300">
                <span>
                  {preview
                    ? "Read-only · Drag to orbit"
                    : moving
                      ? `Select destination for ${moving.name}`
                      : tools.find((t) => t.key === tool)?.hint}
                  {tool !== "inspect" && !moving && " · Inspect to orbit"}
                </span>
                <span className="shrink-0 font-mono text-amber-200">
                  {cursor
                    ? `X ${cursor.x} · Y ${cursor.y}`
                    : `${map.width} × ${map.height}`}
                </span>
              </div>
            </div>

            <aside className="relative min-w-0 border-t border-white/10 @min-[600px]:border-t-0 @min-[600px]:border-l">
              <div
                key={
                  history
                    ? "history"
                    : tool === "inspect" && selected
                      ? `hex-${selected.x}-${selected.y}`
                      : tool
                }
                className="max-h-[30dvh] [scrollbar-width:thin] space-y-3 overflow-y-auto p-3 text-sm @min-[600px]:absolute @min-[600px]:inset-0 @min-[600px]:max-h-none"
              >
                {history ? (
                  <VersionHistory
                    versions={versions}
                    current={base.version}
                    preview={preview}
                    compare={compare}
                    close={() => choose("inspect")}
                    archive={setConfirm}
                    open={(id) => guard.confirmDiscard(() => open(id))}
                    busy={busy}
                  />
                ) : moving ? (
                  <>
                    <p className={label}>Move to hex</p>
                    <p>{moving.name}</p>
                    <p className="text-slate-300">Select a destination on the map.</p>
                    <button
                      type="button"
                      className={cn(control, "border border-white/20")}
                      onClick={() => choose("inspect")}
                    >
                      Cancel move
                    </button>
                  </>
                ) : tool === "place" ? (
                  <SceneryPalette {...{ decorations, asset, setAsset }} />
                ) : tool === "paint" || tool === "erase" ? (
                  <>
                    <p className={label}>Brush size</p>
                    <div className="flex gap-1 rounded-lg bg-black/20 p-1">
                      {[false, true].map((big) => (
                        <button
                          type="button"
                          key={String(big)}
                          aria-pressed={wide === big}
                          className={cn(control, "flex-1")}
                          onClick={() => setWide(big)}
                        >
                          {big ? "7 hexes" : "1 hex"}
                        </button>
                      ))}
                    </div>
                    {tool === "paint" ? (
                      <>
                        <p className={label}>Terrain</p>
                        <div className="grid grid-cols-2 gap-1.5 @min-[600px]:grid-cols-1">
                          {Array.from(registry.values()).map((spec) => (
                            <button
                              type="button"
                              key={spec.key}
                              aria-pressed={ground === spec.key}
                              className={cn(control, "justify-start gap-2 py-1.5")}
                              onClick={() => setGround(spec.key)}
                            >
                              <span
                                className="size-7 shrink-0 rounded-md border border-white/30"
                                style={{
                                  background: `linear-gradient(140deg,${spec.colors.join(",")})`,
                                }}
                              />
                              {spec.name}
                              {ground === spec.key && <Check className="ml-auto" />}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <p className="text-slate-300">
                        Clears scenery on painted hexes. Terrain, buildings and anchors
                        stay in place.
                      </p>
                    )}
                  </>
                ) : (
                  <Inspector
                    {...{
                      map,
                      registry,
                      structures,
                      villageName: village?.name,
                      facings,
                      huntingSign,
                      selected,
                      select,
                      choose,
                      commit,
                      setGround,
                    }}
                  />
                )}
              </div>
            </aside>
          </div>
        </div>
        {confirm && (
          <Modal
            isOpen
            setIsOpen={(open) => {
              if (!open) setConfirm(undefined);
            }}
            isLoading={busy}
            title={confirm.kind === "archive" ? "Archive draft" : "Publish sector"}
            proceed_label={confirm.kind === "archive" ? "Archive" : "Publish"}
            onAccept={() => {
              if (confirm.kind === "publish") persist(true);
              if (confirm.kind === "archive") archive.mutate({ id: confirm.id });
            }}
          >
            {confirm.kind === "archive"
              ? `Archive v${confirm.version}? You can still open it from History.`
              : `Publish ${name} as v${base.latest + 1} in sector ${sector} for all players?${map.buildings?.length ? " This includes building positions and rotations." : ""} ${live ? `The current live version v${live.version} will remain in History.` : ""}`}
          </Modal>
        )}
      </PortalContainerContext.Provider>
    </div>
  );
}

/** Compare a saved landscape at the working camera angle before replacing any edits. */
function VersionHistory({
  preview,
  compare,
  versions,
  current,
  close,
  open,
  archive,
  busy,
}: Pick<WorkspaceProps, "versions" | "open"> & {
  preview?: string;
  compare: (id?: string) => void;
  current: number;
  close: () => void;
  archive: (action: Confirmation) => void;
  busy: boolean;
}) {
  return (
    <>
      <div className="flex items-center justify-between">
        <h3 className="font-bold">Version history</h3>
        <button
          type="button"
          className={control}
          aria-label="Close history"
          onClick={() => close()}
        >
          <X />
        </button>
      </div>
      <p className="text-xs text-slate-300">
        Use the eye to preview. Select a version to edit a copy.
      </p>
      {!versions.length && <p>No versions saved yet.</p>}
      {versions.map((row) => (
        <div
          key={row.id}
          className="flex items-center gap-1 border-b border-white/10 pb-2"
        >
          <button
            className="min-w-0 flex-1 rounded p-1 text-left hover:bg-white/10 aria-current:text-amber-200"
            aria-current={current === row.version}
            type="button"
            disabled={busy}
            onClick={() => open(row.id)}
          >
            <span className="flex items-center gap-2 font-semibold">
              v{row.version}{" "}
              <span
                className={
                  row.status === "PUBLISHED" ? "text-emerald-300" : "text-slate-300"
                }
              >
                {row.status === "PUBLISHED"
                  ? "Live"
                  : row.status === "DRAFT"
                    ? "Draft"
                    : "Archived"}
              </span>
              {current === row.version && <Check className="size-4" />}
            </span>
            <span className="block truncate">{row.name}</span>
            <span className="text-xs text-slate-400">
              {row.createdAt.toLocaleDateString()} {row.publishedBy?.username}
            </span>
          </button>
          <button
            type="button"
            className={control}
            title={`Preview v${row.version}`}
            aria-label={`Preview v${row.version}`}
            aria-pressed={preview === row.id}
            onClick={() => compare(preview === row.id ? undefined : row.id)}
          >
            <Eye />
          </button>
          {row.status === "DRAFT" && (
            <button
              type="button"
              className={control}
              aria-label={`Archive v${row.version}`}
              title="Archive draft"
              onClick={() =>
                archive({
                  kind: "archive",
                  id: row.id,
                  version: row.version,
                })
              }
            >
              <Archive />
            </button>
          )}
        </div>
      ))}
    </>
  );
}

function SceneryPalette({
  decorations,
  asset,
  setAsset,
}: Pick<WorkspaceProps, "decorations"> & {
  asset: string;
  setAsset: (value: string) => void;
}) {
  const [search, filter] = useState("");
  return (
    <>
      <p className={label}>Scenery</p>
      <input
        aria-label="Find scenery"
        placeholder="Find scenery…"
        className={field}
        value={search}
        onChange={(event) => filter(event.target.value)}
      />
      <div className="grid grid-cols-2 gap-1 @min-[600px]:grid-cols-1">
        {Array.from(decorations.keys())
          .filter((key) =>
            pretty(key).toLowerCase().includes(search.trim().toLowerCase()),
          )
          .map((key) => (
            <button
              key={key}
              type="button"
              className={cn(control, "justify-start text-left capitalize")}
              aria-pressed={key === asset}
              onClick={() => setAsset(key)}
            >
              {pretty(key)}
              {asset === key && <Check className="ml-auto" />}
            </button>
          ))}
      </div>
    </>
  );
}

function Inspector({
  huntingSign,
  map,
  registry,
  structures,
  villageName,
  facings,
  selected,
  select,
  choose,
  commit,
  setGround,
}: Pick<WorkspaceProps, "registry"> & {
  huntingSign: ReturnType<typeof useHuntingSign>;
  structures?: NonNullable<WorkspaceProps["village"]>["structures"] | null;
  villageName?: string;
  facings: Map<string, number>;
  map: NormalizedSectorMap;
  selected?: SectorCoordinate;
  select: (cell?: SectorCoordinate) => void;
  choose: (tool: SectorTool, target?: MoveTarget) => void;
  commit: (map: NormalizedSectorMap) => void;
  setGround: (value: string) => void;
}) {
  const tile = selected && getSectorTile(map, selected);
  const atTile = (point: SectorCoordinate) =>
    point.x === selected?.x && point.y === selected?.y;
  const objects = map.objects.filter(
    (item) => item.type === "decoration" && atTile(item),
  );
  const buildings =
    structures?.filter(
      (s) =>
        s.hasPage &&
        s.longitude >= 0 &&
        s.latitude >= 0 &&
        (!tile || (s.longitude === tile.x && s.latitude === tile.y)),
    ) ?? [];
  return (
    <>
      {tile && !!map.buildings?.length && (
        <button
          type="button"
          className={cn(control, "w-full justify-start text-[#ffd28d]")}
          onClick={() => select(undefined)}
        >
          <ArrowLeft />
          All buildings
        </button>
      )}
      {!!buildings.length && (
        <div className="space-y-1">
          {!tile && (
            <p className={label}>
              {villageName ?? "Village"} · {buildings.length} buildings
            </p>
          )}
          {buildings.map((s) => {
            const placement = map.buildings?.find((b) => b.id === s.id);
            if (!placement) return null;
            const degrees = placement.rotation ?? facings.get(s.id) ?? 0;
            const rotate = (rotation?: number) =>
              commit({
                ...map,
                buildings: map.buildings?.map((b) =>
                  b === placement ? { id: b.id, x: b.x, y: b.y, rotation } : b,
                ),
              });
            return (
              <div
                key={s.id}
                className={
                  tile
                    ? "space-y-2 rounded-lg border border-[#ffd28d]/40 bg-[#0e1b2b] p-2"
                    : ""
                }
              >
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className={cn(control, "min-w-0 flex-1 justify-start text-left")}
                    onClick={() => select(placement)}
                  >
                    {s.name}
                  </button>
                  <button
                    type="button"
                    className={cn(control, "text-[#ffd28d]")}
                    title={`Move ${s.name}`}
                    aria-label={`Move ${s.name}`}
                    onClick={() =>
                      choose("move", { kind: "structure", key: s.id, name: s.name })
                    }
                  >
                    <Move />
                    {tile && "Move"}
                  </button>
                </div>
                {tile && (
                  <>
                    <div className="flex items-center justify-between gap-1">
                      <button
                        type="button"
                        className={control}
                        aria-label="Rotate left 15 degrees"
                        title="Rotate left 15°"
                        onClick={() => rotate((degrees + 15) % 360)}
                      >
                        <RotateCcw />
                      </button>
                      <select
                        className={cn(field, "min-w-16 text-center")}
                        aria-label="Building rotation"
                        value={placement.rotation ?? "auto"}
                        onChange={(event) =>
                          rotate(
                            event.target.value === "auto"
                              ? undefined
                              : Number(event.target.value),
                          )
                        }
                      >
                        <option value="auto">
                          {placement.rotation === undefined
                            ? `Auto · ${degrees}°`
                            : "Automatic"}
                        </option>
                        {Array.from({ length: 24 }, (_, i) => (
                          <option key={i} value={i * 15}>
                            {i * 15}°
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className={control}
                        aria-label="Rotate right 15 degrees"
                        title="Rotate right 15°"
                        onClick={() => rotate((degrees + 345) % 360)}
                      >
                        <RotateCw />
                      </button>
                    </div>
                    <p className="text-xs text-slate-300">
                      Rotates around the entrance. Changes go live on publish.
                    </p>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
      {tile ? (
        <>
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold">
              Hex {tile.x}, {tile.y}
            </h3>
            <button
              type="button"
              className={control}
              aria-label="Clear selection"
              onClick={() => select(undefined)}
            >
              <X />
            </button>
          </div>
          <button
            type="button"
            className={cn(control, "w-full justify-start border border-white/15")}
            onClick={() => {
              setGround(tile.terrain);
              choose("paint");
            }}
          >
            <span
              className="size-4 rounded"
              style={{
                background: registry.get(tile.terrain)?.swatchColor,
              }}
            />
            {registry.get(tile.terrain)?.name}
            <Brush className="ml-auto" />
          </button>
          <div className="grid grid-cols-2 gap-2 @min-[600px]:grid-cols-1">
            <label>
              Zone
              <select
                className={field}
                value={tile.zone}
                onChange={(event) =>
                  commit({
                    ...map,
                    tiles: map.tiles.map((t) =>
                      t === tile
                        ? {
                            ...tile,
                            zone: event.target.value as typeof tile.zone,
                          }
                        : t,
                    ),
                  })
                }
              >
                {SECTOR_MAP_ZONES.map((zone) => (
                  <option key={zone}>{zone}</option>
                ))}
              </select>
            </label>
            <label>
              Battle biome
              <select
                className={field}
                value={tile.battleBiome}
                onChange={(event) =>
                  commit({
                    ...map,
                    tiles: map.tiles.map((t) =>
                      t === tile
                        ? {
                            ...tile,
                            battleBiome: event.target.value as typeof tile.battleBiome,
                          }
                        : t,
                    ),
                  })
                }
              >
                {COMBAT_BIOMES.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
            </label>
            <label htmlFor="sector-editor-cost">
              Walk cost
              <NumberInput
                id="sector-editor-cost"
                className={field}
                step="any"
                min={0}
                key={`${tile.x},${tile.y},${tile.walkCost}`}
                defaultValue={tile.walkCost}
                onBlur={(event) => {
                  const input = event.currentTarget;
                  if (!input.value || !input.validity.valid) {
                    input.value = String(tile.walkCost);
                    return;
                  }
                  if (tile.walkCost !== input.valueAsNumber)
                    commit({
                      ...map,
                      tiles: map.tiles.map((t) =>
                        t === tile ? { ...tile, walkCost: input.valueAsNumber } : t,
                      ),
                    });
                }}
              />
            </label>
          </div>
          {objects.map((item) => (
            <div key={item.id} className="space-y-1 border-t border-white/10 pt-2">
              <div className="flex items-center">
                <span className="mr-auto capitalize">
                  {pretty(item.assetKey ?? "Scenery")}
                </span>
                <button
                  type="button"
                  aria-label="Move scenery"
                  className={control}
                  onClick={() =>
                    choose("move", {
                      kind: "object",
                      key: item.id,
                      name: item.assetKey ?? "Scenery",
                    })
                  }
                >
                  <Move />
                </button>
                <button
                  type="button"
                  aria-label="Remove scenery"
                  className={control}
                  onClick={() =>
                    commit({
                      ...map,
                      objects: map.objects.filter((obj) => obj !== item),
                    })
                  }
                >
                  <Trash2 />
                </button>
              </div>
              <div className="flex gap-1">
                {(["scale", "offsetX", "offsetY"] as const).map((prop) => (
                  <label
                    htmlFor={`prop-${item.id}-${prop}`}
                    key={prop}
                    className="min-w-0 flex-1 text-xs text-slate-300"
                  >
                    {prop === "scale"
                      ? "Scale"
                      : prop === "offsetX"
                        ? "Shift X"
                        : "Shift Y"}
                    <NumberInput
                      id={`prop-${item.id}-${prop}`}
                      optional
                      className={cn(field, "px-1")}
                      min={prop === "scale" ? 0.01 : -1}
                      max={prop === "scale" ? 10 : 1}
                      step="any"
                      key={item[prop]}
                      defaultValue={item[prop]}
                      placeholder="Auto"
                      onBlur={(event) => {
                        const input = event.currentTarget;
                        if (!input.validity.valid) {
                          input.value = String(item[prop] ?? "");
                          return;
                        }
                        const value = input.value ? input.valueAsNumber : undefined;
                        if (item[prop] !== value)
                          commit({
                            ...map,
                            objects: map.objects.map((obj) =>
                              obj === item ? { ...item, [prop]: value } : obj,
                            ),
                          });
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </>
      ) : (
        <>
          <p className={label}>Overview</p>
          <div className="space-y-1">
            <h3 className="text-lg font-bold">{villageName ?? map.name}</h3>
            <p className="text-slate-300">
              {map.tiles.length} hexes ·{" "}
              {map.objects.filter((o) => o.type === "decoration").length} props
            </p>
          </div>
          <p className="text-slate-300">
            Select a hex to edit its properties or choose a brush above.
          </p>
        </>
      )}
      {(!tile || map.anchors.some(atTile)) && <p className={label}>Anchors</p>}
      {map.anchors
        .filter((a) => !tile || atTile(a))
        .map((anchor) => (
          <div key={anchor.key} className="flex items-center gap-1">
            <button
              type="button"
              className={cn(control, "min-w-0 flex-1 justify-start")}
              onClick={() => select({ x: anchor.x, y: anchor.y })}
            >
              <MapPin />
              <span className="truncate">{anchor.key}</span>
            </button>
            <button
              type="button"
              className={control}
              title={`Move ${anchor.key}`}
              aria-label={`Move ${anchor.key}`}
              onClick={() =>
                choose("move", {
                  kind: "anchor",
                  key: anchor.key,
                  name: anchor.key,
                })
              }
            >
              <Move />
            </button>
          </div>
        ))}
      {tile && (
        <HuntingSignEditor {...huntingSign} map={map} cell={tile} commit={commit} />
      )}
      {tile && (
        <AnchorEditor
          key={`${tile.x},${tile.y}`}
          map={map}
          cell={tile}
          commit={commit}
        />
      )}
    </>
  );
}
/** Edit travel links at their source. An anchor with an outgoing link must be unlinked first. */
function AnchorEditor({
  map,
  cell: { x, y },
  commit,
}: {
  map: NormalizedSectorMap;
  cell: SectorCoordinate;
  commit: (map: NormalizedSectorMap) => void;
}) {
  const anchors = map.anchors.filter((a) => a.x === x && a.y === y);
  return (
    <div className="space-y-2">
      <form
        className="flex items-center"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const key = String(new FormData(form).get("anchor")).trim();
          if (!key || map.anchors.some((a) => a.key === key)) {
            form
              .querySelector("input")
              ?.setCustomValidity("Choose a unique anchor name.");
            form.reportValidity();
            return;
          }
          commit({ ...map, anchors: [...map.anchors, { x, y, key }] });
          form.reset();
        }}
      >
        <input
          className={field}
          required
          maxLength={191}
          name="anchor"
          aria-label="New anchor"
          placeholder="New anchor"
          onChange={(event) => event.target.setCustomValidity("")}
        />
        <button className={control} type="submit" aria-label="Add anchor">
          <Check />
        </button>
      </form>
      <ResourceAnchorEditor map={map} cell={{ x, y }} commit={commit} />
      {anchors.map(({ key, post }) => {
        const links = map.exits.filter((exit) => exit.fromAnchor === key);
        return (
          <details key={key}>
            <summary className="cursor-pointer break-all text-amber-200">
              {key} ·{" "}
              {postResident(post, map.anchors)?.name ??
                (post ? "Quest post" : `${links.length} exits`)}
            </summary>
            {key !== "spawn.default" && (
              <VillagePostEditor
                key={JSON.stringify([key, post])}
                anchor={key}
                anchors={map.anchors}
                post={post}
                save={(value) =>
                  commit({
                    ...map,
                    anchors: map.anchors.map((a) =>
                      a.key === key ? { ...a, post: value } : a,
                    ),
                  })
                }
              />
            )}
            {links.map((exit) => (
              <div
                key={JSON.stringify(exit)}
                className="flex items-center justify-between"
              >
                {exit.targetSector} · {exit.targetAnchor}
                <button
                  type="button"
                  className={control}
                  aria-label="Remove exit"
                  onClick={() =>
                    commit({ ...map, exits: map.exits.filter((e) => e !== exit) })
                  }
                >
                  <X />
                </button>
              </div>
            ))}
            <form
              className="my-1 space-y-1"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const data = new FormData(form);
                const targetSector = Number(data.get("target")),
                  targetAnchor = String(data.get("dest")).trim(),
                  cost = data.get("cost");
                if (
                  !targetAnchor ||
                  links.some(
                    (exit) =>
                      exit.targetSector === targetSector &&
                      exit.targetAnchor === targetAnchor,
                  )
                )
                  return;
                commit({
                  ...map,
                  exits: [
                    ...map.exits,
                    {
                      fromAnchor: key,
                      targetSector,
                      targetAnchor,
                      travelCost: cost ? Number(cost) : undefined,
                    },
                  ],
                });
                form.reset();
              }}
            >
              <NumberInput
                className={field}
                name="target"
                aria-label="Target sector"
                placeholder="Target sector"
                min={MAP_SECTOR_ID_MIN}
                max={MAP_SECTOR_ID_MAX}
                required
              />
              <input
                className={field}
                name="dest"
                aria-label="Target anchor"
                placeholder="Target anchor"
                maxLength={191}
                required
              />
              <NumberInput
                optional
                className={field}
                name="cost"
                aria-label="Travel cost"
                placeholder="Travel cost"
                min={0}
                step="any"
              />
              <button className={control} type="submit">
                Add exit
                <ChevronRight />
              </button>
            </form>
            {key !== "spawn.default" && !links.length && (
              <button
                type="button"
                className={control}
                onClick={() =>
                  commit({
                    ...map,
                    anchors: map.anchors.filter((a) => a.key !== key),
                    objects: map.objects.filter(
                      (item) => item.type === "decoration" || item.anchorKey !== key,
                    ),
                  })
                }
              >
                <Trash2 />
                Remove anchor
              </button>
            )}
          </details>
        );
      })}
    </div>
  );
}

type SectorProps = { sector: number; changeSector: (sector: number) => void };
type WorkspaceProps = SectorProps & {
  versions: RouterOutputs["worldMap"]["listSectorMaps"];
  initial?: NormalizedSectorMap;
  version: number;
  latest: number;
  open: (id: string) => void;
  village: RouterOutputs["travel"]["getVillageInSector"] | undefined;
  decorations: ReturnType<typeof mergeDecorationAssets>;
  registry: ReturnType<typeof mergeTerrainSpecs>;
};
type MoveTarget = {
  kind: "structure" | "object" | "anchor";
  key: string;
  name: string;
};
type Confirmation =
  | { kind: "publish" }
  | { kind: "archive"; id: string; version: number };

/** Apply one post edit as a single undoable map change, without rebuilding the scene per keystroke. */
export function VillagePostEditor({
  post,
  anchor,
  anchors = [],
  save,
}: {
  post?: VillagePost;
  anchors?: NormalizedSectorMap["anchors"];
  anchor: string;
  save: (post?: VillagePost) => void;
}) {
  const [person, enablePerson] = useState(!!post?.resident);
  const [tasks, enableTasks] = useState(!!post?.companion);
  const [tower, enableTower] = useState(!!post?.pyramid);
  const [problem, report] = useState("");
  const { data } = api.worldMap.encounterPosts.useQuery();
  const dependencies = data?.routes
    .filter((r) => r.anchors.includes(anchor))
    .map((r) => r.name);
  const resident = post?.resident;
  const visitors = anchors.filter((a) => a.key !== anchor && a.post?.resident?.onVisit);
  return (
    <form
      className="my-2 space-y-2 border-y border-white/15 py-2"
      onSubmit={(e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        const read = (key: string) => String(values.get(key) ?? "").trim();
        const conversation = (part: string) => ({
          label: read(`${part}-label`),
          line: read(`${part}-line`),
          prompt: read(`${part}-prompt`),
          answer: read(`${part}-answer`),
        });
        const parsed = villagePost.safeParse({
          side: Number(read("side")),
          prop: read("prop") || undefined,
          propOnVisit: read("prop") && read("propOnVisit") ? true : undefined,
          visitorFrom: read("visitorFrom") || undefined,
          pyramid:
            person && tower
              ? {
                  questId: read("tower"),
                  briefing: conversation("briefing"),
                  ending: conversation("ending"),
                }
              : undefined,
          companion:
            person && tasks
              ? {
                  questId: read("questId"),
                  questType: read("questType"),
                  prompt: read("prompt"),
                  assignment: read("assignment"),
                  searching: read("searching"),
                  returned: read("returned"),
                }
              : undefined,
          resident: person
            ? {
                name: read("name"),
                role: read("role"),
                isDutyOfficer: read("isDutyOfficer") ? true : undefined,
                onVisit: read("onVisit") ? true : undefined,
                npcPortrait: read("npcPortrait") || undefined,
                gender: read("gender"),
                greeting: read("greeting"),
                attributes: read("attributes")
                  .split(",")
                  .map((a) => a.trim())
                  .filter(Boolean),
                clothing: {
                  top: read("top"),
                  trousers: read("trousers"),
                  footwear: read("footwear"),
                },
              }
            : undefined,
        });
        if (!parsed.success) {
          report(parsed.error.issues[0]?.message ?? "Check the resident details.");
          return;
        }
        report("");
        save(parsed.data);
      }}
    >
      <p className={label}>Quest post</p>
      <p className="text-xs text-slate-300">
        Players stand on the anchor. Place the resident and scenery beside it.
      </p>
      {!!dependencies?.length && (
        <p className="text-xs text-amber-200">Used by {dependencies.join(", ")}</p>
      )}
      <label>
        Position
        <select className={field} name="side" defaultValue={post?.side ?? 1}>
          {sectorNeighborDirections.map((direction, i) => (
            <option key={direction} value={i}>
              {direction}
            </option>
          ))}
        </select>
      </label>
      <label>
        Scenery
        <select name="prop" className={field} defaultValue={post?.prop ?? ""}>
          <option value="">None</option>
          {Object.entries(villageScenery).map(([key, { label }]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="propOnVisit" defaultChecked={post?.propOnVisit} />
        Show scenery only during a quest stop
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={person}
          onChange={(e) => enablePerson(e.target.checked)}
        />
        Resident
      </label>
      {!person && (!!visitors.length || post?.visitorFrom) && (
        <label className="block">
          Visiting resident
          <select
            className={field}
            name="visitorFrom"
            defaultValue={post?.visitorFrom ?? ""}
          >
            <option value="">None</option>
            {post?.visitorFrom && !visitors.some((a) => a.key === post.visitorFrom) && (
              <option value={post.visitorFrom}>
                {post.visitorFrom} (missing visitor)
              </option>
            )}
            {visitors.map((a) => (
              <option key={a.key} value={a.key}>
                {a.post?.resident?.name} · {a.key}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-300">
            Shares the character from another post during this stop.
          </span>
        </label>
      )}
      {person && (
        <>
          <label>
            Name
            <input
              name="name"
              className={field}
              defaultValue={resident?.name}
              maxLength={100}
              required
            />
          </label>
          <label>
            Role
            <input
              name="role"
              className={field}
              defaultValue={resident?.role}
              maxLength={100}
              required
            />
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="isDutyOfficer"
              defaultChecked={resident?.isDutyOfficer}
            />
            Mission Hall officer
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="onVisit" defaultChecked={resident?.onVisit} />
            Show resident only during a quest stop
          </label>
          <label>
            Greeting
            <textarea
              name="greeting"
              className={cn(field, "h-20")}
              defaultValue={resident?.greeting}
              maxLength={1200}
              required
            />
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={tasks}
              onChange={(e) => enableTasks(e.target.checked)}
            />
            Offer a companion task
          </label>
          {tasks && <CompanionTaskEditor task={post?.companion} />}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={tower}
              onChange={(e) => enableTower(e.target.checked)}
            />
            Introduce a Battle Pyramid
          </label>
          {tower && <PyramidVisitEditor visit={post?.pyramid} />}
          <ResidentOutfit
            portrait={resident?.npcPortrait}
            field={field}
            control={control}
          />
          <label>
            Gender
            <select name="gender" className={field} defaultValue={resident?.gender}>
              <option>Female</option>
              <option>Male</option>
            </select>
          </label>
          <label>
            Appearance
            <textarea
              name="attributes"
              className={cn(field, "h-16")}
              placeholder="Ponytail, Black hair, Amber eyes"
              defaultValue={resident?.attributes.join(", ")}
            />
          </label>
          {(["top", "trousers", "footwear"] as const).map((slot) => (
            <label key={slot} className="capitalize">
              {slot}
              <select
                className={field}
                name={slot}
                defaultValue={resident?.clothing[slot] ?? defaultStarterClothing[slot]}
              >
                {characterColors.map((color) => (
                  <option key={color} value={color}>
                    {color}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
      <button type="submit" className={cn(control, "bg-amber-200/15 text-amber-200")}>
        {post ? "Apply changes" : "Create post"}
      </button>
      {post && (
        <button type="button" className={control} onClick={() => save()}>
          Remove post
        </button>
      )}
    </form>
  );
}

/** Keep an unavailable assignment visible so editing a greeting cannot silently replace it. */
function PyramidVisitEditor({ visit }: { visit?: VillagePost["pyramid"] }) {
  const [id, choose] = useState(visit?.questId ?? "");
  const names = api.quests.getAllNames.useQuery();
  const choices = names.data?.filter((q) => q.questType === "battlepyramid");
  return (
    <fieldset className="space-y-2 border border-white/15 p-2">
      <legend>Optional tower visit</legend>
      <p className="text-xs text-slate-300">
        Village posts give directions from Battle Pyramid. The return story requires a
        completed climb.
      </p>
      <label>
        Tower
        <select
          required
          name="tower"
          value={id}
          onChange={(e) => choose(e.target.value)}
          className={field}
        >
          <option value="">Choose a tower</option>
          {visit && !choices?.some((q) => q.id === visit.questId) && (
            <option value={visit.questId}>{visit.questId}</option>
          )}
          {choices?.map((q) => (
            <option key={q.id} value={q.id}>
              {q.name}
            </option>
          ))}
        </select>
      </label>
      {names.isError && <p role="alert">Could not load the towers.</p>}
      {(["briefing", "ending"] as const).map((part) => (
        <fieldset key={part}>
          <legend>
            {part === "briefing" ? "Introduction" : "After a successful climb"}
          </legend>
          {(
            [
              ["label", "Topic"],
              ["line", "Resident’s words"],
              ["prompt", "Player’s question"],
              ["answer", "Resident’s answer"],
            ] as const
          ).map(([name, label]) => (
            <label key={name}>
              {label}
              <textarea
                name={`${part}-${name}`}
                className={field}
                defaultValue={visit?.[part][name]}
                required
                maxLength={name === "prompt" || name === "label" ? 100 : 1200}
              />
            </label>
          ))}
        </fieldset>
      ))}
    </fieldset>
  );
}

function CompanionTaskEditor({ task }: { task?: VillagePost["companion"] }) {
  const [id, choose] = useState(task?.questId ?? "");
  const names = api.quests.getAllNames.useQuery();
  const choices = names.data?.filter((q) => isPetTaskQuestType(q.questType));
  const selected = choices?.find((q) => q.id === id);
  return (
    <fieldset className="space-y-2 border border-white/15 p-2">
      <legend>Companion assignment</legend>
      <p className="text-xs text-slate-300">
        Enable companion tasks on the chosen quest. Only its final rewards apply.
      </p>
      <input
        type="hidden"
        name="questType"
        value={selected?.questType ?? task?.questType ?? ""}
      />
      <label>
        Contract
        <select
          required
          className={field}
          name="questId"
          value={id}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Choose a contract</option>
          {id && !selected && <option value={id}>{id}</option>}
          {choices?.map((q) => (
            <option key={q.id} value={q.id}>
              {q.name} · {q.questType}
            </option>
          ))}
        </select>
      </label>
      {names.isError && <p role="alert">Could not load the contracts.</p>}
      {(
        [
          ["prompt", "Question about the task"],
          ["assignment", "Resident’s answer"],
          ["searching", "While the companion is away"],
          ["returned", "After a successful return"],
        ] as const
      ).map(([name, text]) => (
        <label key={name}>
          {text}
          <textarea
            name={name}
            className={cn(field, "h-20")}
            defaultValue={task?.[name]}
            required
            maxLength={name === "prompt" ? 100 : 1200}
          />
        </label>
      ))}
    </fieldset>
  );
}

/** Keep a selected contract while inspecting neighbouring hexes. Only an expanded
 * staff control needs the habitat catalogue, including unpublished contracts. */
function useHuntingSign() {
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  const habitats = api.hunting.getAll.useQuery(undefined, { enabled: open });
  return { open, setOpen, id, setId, habitats };
}

function HuntingSignEditor({
  map,
  cell,
  commit,
  open,
  setOpen,
  id,
  setId,
  habitats,
}: ReturnType<typeof useHuntingSign> & {
  map: NormalizedSectorMap;
  cell: SectorCoordinate;
  commit: (map: NormalizedSectorMap) => void;
}) {
  const choices = useMemo(
    () =>
      habitats.data?.flatMap(({ content }) =>
        content.contracts
          .filter((c) => c.sectors.includes(map.sector))
          .map((contract) => ({
            contract,
            disabled: !contract.enabled || !content.enabled,
          })),
      ),
    [habitats.data, map.sector],
  );
  const selected = choices?.find((c) => c.contract.id === id)?.contract;
  const preview = useMemo(
    () => (open && selected ? previewHuntingSign(map, cell, selected) : undefined),
    [open, selected, map, cell],
  );
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer">Hunting sign</summary>
      <p className="py-2 text-xs text-slate-300">
        The first pin replaces this creature’s natural trails. Add up to four signs to
        rotate after wins. Pinning does not enable a contract.
      </p>
      {habitats.isError ? (
        <Button size="sm" onClick={() => void habitats.refetch()}>
          Retry loading habitats
        </Button>
      ) : choices?.length === 0 ? (
        <p>No hunting contracts in this sector.</p>
      ) : (
        <div className="flex items-center gap-1">
          <select
            className={field}
            aria-label="Hunting contract"
            value={selected?.id ?? ""}
            onChange={(e) => setId(e.target.value)}
          >
            <option value="">
              {habitats.isLoading ? "Loading contracts…" : "Choose a contract"}
            </option>
            {choices?.map(({ contract, disabled }) => (
              <option key={contract.id} value={contract.id}>
                {contract.name}
                {disabled ? " (disabled)" : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={control}
            disabled={!preview?.anchor}
            title={preview?.error ?? "Pin hunting sign"}
            aria-label="Pin hunting sign"
            onClick={() => {
              if (preview?.anchor)
                commit({ ...map, anchors: [...map.anchors, preview.anchor] });
            }}
          >
            <MapPin />
          </button>
        </div>
      )}
      {preview && (
        <div className="space-y-1 py-2 text-xs" role="status">
          {preview.provisional && (
            <p>
              Preview assumes flight. After publishing, turn on Customize tracks in the
              hunting editor and choose a reaction.
            </p>
          )}
          <p>Sign → Approach → Quarry</p>
          <TrailPositions label="Current" trails={preview.before} />
          {preview.after && <TrailPositions label="With pin" trails={preview.after} />}
          {preview.error && <p className="text-amber-300">{preview.error}</p>}
        </div>
      )}
    </details>
  );
}

function TrailPositions({ label, trails }: { label: string; trails: HuntTrail[] }) {
  return (
    <div>
      <strong>{label}</strong>
      {trails.length === 0
        ? " · No signs"
        : trails.map((route) => (
            <p key={`${route.track.x},${route.track.y}`}>
              {[route.track, route.approach, route.target]
                .map((p) => `${p.x},${p.y}`)
                .join(" → ")}
            </p>
          ))}
    </div>
  );
}

/** Resource pins share the map's normal anchor publishing, selection, movement and undo. */
function ResourceAnchorEditor({
  map,
  cell,
  commit,
}: {
  map: NormalizedSectorMap;
  cell: SectorCoordinate;
  commit: (map: NormalizedSectorMap) => void;
}) {
  const [open, setOpen] = useState(false);
  const [questId, setQuestId] = useState("");
  const names = api.gathering.pinOptions.useQuery(
    { sector: map.sector },
    { enabled: open },
  );
  const selected = names.data?.find((option) => option.id === questId);
  const pinned =
    open &&
    names.data?.find((option) =>
      map.anchors.some(
        (anchor) =>
          anchor.x === cell.x &&
          anchor.y === cell.y &&
          anchor.key.startsWith(`resource.${option.id}.`),
      ),
    );
  const pin =
    open && selected && !pinned ? resourcePin(map, cell, selected.id) : undefined;
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer">Gathering site</summary>
      <p className="py-2 text-xs text-slate-300">
        Pin a timed collection to dry ground away from buildings and exits. Up to four
        pins rotate after each harvest. Sector and character requirements still apply.
        Leave unpinned for natural placement.
      </p>
      {names.isError ? (
        <Button size="sm" onClick={() => void names.refetch()}>
          Retry loading contracts
        </Button>
      ) : pinned ? (
        <p role="status" className="flex items-center gap-1 text-lime-200">
          <MapPin aria-hidden className="size-4" /> {pinned.name} is pinned here.
        </p>
      ) : (
        <div className="flex items-center gap-1">
          <select
            className={field}
            aria-label="Gathering contract"
            value={questId}
            onChange={(event) => setQuestId(event.target.value)}
          >
            <option value="">
              {names.isLoading ? "Loading contracts…" : "Choose a contract"}
            </option>
            {names.data?.map((quest) => (
              <option key={quest.id} value={quest.id}>
                {quest.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={control}
            disabled={!pin?.anchor}
            title={pin?.error ?? "Pin gathering site"}
            aria-label="Pin gathering site"
            onClick={() => {
              if (pin?.anchor)
                commit({ ...map, anchors: [...map.anchors, pin.anchor] });
            }}
          >
            <MapPin />
          </button>
        </div>
      )}
      {pin?.error && (
        <p className="text-xs text-amber-300" role="status">
          {pin.error}
        </p>
      )}
    </details>
  );
}
