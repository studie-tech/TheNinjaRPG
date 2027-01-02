import { nanoid } from "nanoid";
import { useId, useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/number-input";
import {
  FIELD_READER_QUEST_TYPES,
  isPetTaskQuestType,
  LOCAL_GREETING_QUEST_TYPES,
  MAP_SECTOR_ID_MAX,
  SECTOR_MAP_MAX_DIMENSION,
  VILLAGE_SYNDICATE_ID,
} from "@/drizzle/constants";
import ContentBox from "@/layout/ContentBox";
import Link from "@/layout/Link";
import SectorPreview from "@/layout/SectorPreview";
import { routeScenery } from "@/libs/quest/encounter";
import { dutyOfficer, officerPost } from "@/libs/quest/villageOfficer";
import { mergeDecorationAssets } from "@/libs/sector-map/decorations";
import { unpackSectorMap } from "@/libs/sector-map/packing";
import { isValidSectorId } from "@/libs/sector-map/sector-ids";
import { mergeTerrainSpecs } from "@/libs/sector-map/terrains";
import { ResidentOutfit } from "@/screens/manual/ResidentOutfit";
import { stripHtmlPreview } from "@/utils/string";
import {
  briefingAnchor,
  departurePosts,
  encounterProblem,
  encounterSectorProblem,
  fieldBattles,
  fieldReaderStops,
  isFarmLesson,
  isReaderChoice,
  isVillageStop,
  missingFieldPost,
  missingPost,
  type PostDialogue,
  postDialogue,
  postPickupSeconds,
  postResident,
  type ReaderVisit,
  readerArrivals,
  supportsResidentBriefing,
  usesEncounterPosts,
  type VillageEncounter,
  type VillagePost,
  villageEncounter,
  villagePost,
  villageScenery,
} from "@/validators/encounter";
import {
  type AllObjectivesType,
  MoveToObjective,
  type ZodQuestFormType,
} from "@/validators/objectives";
import { starterClothingPalettes } from "@/validators/spriteWardrobe";

const field =
  "mt-1 mb-2 w-full min-w-0 rounded-md border bg-background px-2 py-1.5 text-foreground";
// Objective IDs may themselves be "briefing", "return" or "ending".
const objectiveTab = (id: string) => `objective:${id}`;
const blank = { line: "", questions: [] };
const blankStep = (
  objectiveId: string,
  action = "",
): VillageEncounter["steps"][number] => ({
  ...blank,
  objectiveId,
  anchor: "",
  action,
  label: "",
  seconds: 0,
  followUp: "",
});

/** Author interactions by stable graph ID, so rearranging nodes never reassigns dialogue. */
export function VillageEncounterEditor({
  quest,
  change,
  setObjectives,
  disabled,
}: {
  quest: ZodQuestFormType;
  change: (scene?: VillageEncounter) => void;
  setObjectives: (nodes: AllObjectivesType[]) => void;
  disabled: boolean;
}) {
  const { objectives, encounter: scene } = quest.content;
  const [preview, showPreview] = useState(false);
  const [tab, setTab] = useState("briefing");
  const [question, setQuestion] = useState<number>();
  const secondsId = useId();
  const distanceId = useId();
  const [locationId, chooseLocation] = useState("");
  const fields = fieldBattles(objectives);
  const sectors = [...new Set(fields.flatMap((f) => f.sectors))].filter(
    isValidSectorId,
  );
  const { data, error } = api.worldMap.encounterPosts.useQuery(
    sectors.length ? { sectors } : undefined,
    { enabled: !!scene, refetchOnWindowFocus: "always" },
  );
  const select = (next: string) => {
    setTab(next);
    setQuestion(undefined);
  };
  const villages =
    data?.villages.filter((v) => usesEncounterPosts(quest.requiredVillage, scene, v)) ??
    [];
  const village = villages.find((v) => v.id === locationId) ?? villages[0];
  const patrol = fields.find((f) => objectiveTab(f.objectiveId) === tab);
  const fieldMaps = sectors.map((sector) => ({
    id: String(sector),
    name: `Sector ${sector}`,
    sector,
    anchors: data?.fields.find((f) => f.sector === sector)?.anchors,
  }));
  const locations = patrol
    ? fieldMaps.filter((m) => patrol.sectors.includes(m.sector))
    : villages;
  const location = locations.find((v) => v.id === locationId) ?? locations[0];
  const anchors = location?.anchors ?? [];
  const board = data?.villages.find((v) => v.id === VILLAGE_SYNDICATE_ID);
  const sharedContact =
    !quest.requiredVillage &&
    (quest.questType === "errand" || quest.questType === "starter");
  const farm = isFarmLesson(quest);
  const steps = objectives
    .filter((o, index) =>
      farm
        ? o.task === "dialog" &&
          (scene ? scene.steps.some((s) => s.objectiveId === o.id) : index === 0)
        : isVillageStop(o),
    )
    .map(
      (o) =>
        scene?.steps.find((s) => s.objectiveId === o.id) ??
        blankStep(o.id, o.task === "dialog" ? "Choose a reply" : ""),
    );
  const homeSteps = steps.filter(
    (s) => !fields.some((f) => f.objectiveId === s.objectiveId),
  );
  const start = () => {
    const first =
      objectives[0] ??
      MoveToObjective.parse({
        task: "move_to_location",
        id: nanoid(5),
        sectorType: "user_village",
        locationType: "specific",
      });
    if (!objectives.length) setObjectives([first]);
    change({
      briefing: blank,
      steps: steps.length ? steps : [blankStep(first.id)],
      handIn: {
        ...blank,
        objectiveId: homeSteps[0]?.objectiveId ?? first.id,
        label: "Return for your reward",
      },
    });
    select("briefing");
  };
  if (!scene)
    return (
      <ContentBox title="Village encounter" initialBreak>
        <div className="flex flex-wrap items-center justify-between gap-2 p-3">
          {farm ? (
            <p>
              Begin with spoken dialogue, select the instructor’s replies and leave
              written notes with the farm objectives. End with a reply to the instructor
              and a win.
            </p>
          ) : (
            <p>
              Stage this solo {quest.questType} at named village posts. With a required
              village, battles can also draw a sector from a list. Use consecutive
              travel, collection or battle objectives. Add dialogue choices after the
              first stop. A defeat can lead to a reset without a separate stop.
            </p>
          )}
          <Button
            disabled={
              disabled ||
              !quest.consecutiveObjectives ||
              quest.teamEnabled ||
              objectives[0]?.task === "reset_quest" ||
              (farm
                ? objectives[0]?.task !== "dialog"
                : objectives[0]?.task === "dialog" ||
                  objectives.some((o) => !isVillageStop(o) && o.task !== "reset_quest"))
            }
            onClick={start}
          >
            Set up live dialogue
          </Button>
        </div>
      </ContentBox>
    );
  const step = steps.find((s) => objectiveTab(s.objectiveId) === tab);
  const departures =
    step && !patrol
      ? departurePosts(homeSteps, objectives, step.objectiveId)
      : new Set<string>();
  const objective = objectives.find((o) => o.id === step?.objectiveId);
  const battle = objective?.task === "defeat_opponents";
  const lesson = objective?.task === "start_battle";
  const replies = objective?.task === "dialog" ? objective.nextObjectiveId : undefined;
  const pickup = postPickupSeconds(objective);
  const seconds = pickup || step?.seconds;
  const returning = tab === "return";
  const dialogue = step ?? (returning ? scene.handIn : scene.briefing);
  const update = (patch: Partial<VillageEncounter["steps"][number]>) => {
    if (step)
      change({
        ...scene,
        steps: steps.map((s) => (s === step ? { ...s, ...patch } : s)),
      });
    else if (returning) change({ ...scene, handIn: { ...scene.handIn, ...patch } });
    else change({ ...scene, briefing: { ...scene.briefing, ...patch } });
  };
  const target =
    step ??
    (returning
      ? homeSteps.find((s) => s.objectiveId === scene.handIn.objectiveId)
      : undefined);
  const officer =
    village?.id === VILLAGE_SYNDICATE_ID ? undefined : officerPost(anchors);
  const focus =
    target?.anchor ??
    (!returning ? (briefingAnchor(scene, village?.id) ?? officer?.key) : undefined);
  const anchor = anchors.find((a) => a.key === focus);
  const resident = postResident(anchor?.post, anchors);
  const pendingProp = patrol
    ? step?.pendingProp
    : routeScenery(objectives, homeSteps, objective).find((s) => s.anchor === focus)
        ?.pendingProp;
  const prop =
    step && resident && anchor?.post?.prop
      ? villageScenery[pendingProp ?? anchor.post.prop]
      : undefined;
  const problem = encounterProblem(quest);
  const hasPosts = steps.every((s) => s.anchor);
  const validation = villageEncounter.safeParse(scene);
  const issue = validation.error?.issues[0];
  const [section, index, part] = issue?.path ?? [];
  const issueField =
    section === "steps" && typeof index === "number"
      ? `Stop ${index + 1} · ${String(part)}`
      : `${String(section)} · ${String(index)}`;
  // A field-only draft needs its first village stop before the route can validate.
  const canAddStep = fields.length
    ? quest.requiredVillage && village && (!homeSteps.length || !problem)
    : !farm && !problem && objectives[0]?.task !== "start_battle";
  const addStep = () => {
    const first = objectives[0];
    const homeSector = fields.length
      ? village?.sector
      : first &&
          isVillageStop(first) &&
          first.task !== "dialog" &&
          first.task !== "start_battle" &&
          first.sectorType === "specific"
        ? first.sector
        : undefined;
    const next = MoveToObjective.parse({
      task: "move_to_location",
      id: nanoid(5),
      sectorType: homeSector !== undefined ? "specific" : "user_village",
      sector: homeSector,
      locationType: "specific",
    });
    setObjectives([
      ...objectives.map((o) =>
        !isVillageStop(o) || o.task === "dialog" || o.nextObjectiveId
          ? o
          : { ...o, nextObjectiveId: next.id },
      ),
      next,
    ]);
    change({
      ...scene,
      steps: [...steps, blankStep(next.id)],
      handIn: homeSteps.length
        ? scene.handIn
        : { ...scene.handIn, objectiveId: next.id },
    });
    select(objectiveTab(next.id));
  };
  return (
    <ContentBox title="Village encounter" initialBreak>
      <fieldset className="@container space-y-3 p-3" disabled={disabled}>
        <div className="flex flex-wrap items-center gap-2">
          <label>
            Rehearse in{" "}
            <select
              className="bg-background rounded border p-1"
              value={location?.id ?? ""}
              onChange={(e) => chooseLocation(e.target.value)}
            >
              {patrol && !locations.length && (
                <option value="">Choose sectors in Quest Flow</option>
              )}
              {locations.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          {location && (
            <Link
              className="underline"
              href={`/manual/world/sector-maps?sector=${location.sector}`}
              target="_blank"
            >
              Edit posts ↗
            </Link>
          )}
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={() => {
              if (
                window.confirm(
                  "Remove live dialogue from this draft? Objectives will remain.",
                )
              )
                change(undefined);
            }}
          >
            Remove dialogue
          </Button>
        </div>
        {farm && (
          <fieldset className="grid gap-1">
            <legend>Spoken at the instructor’s post</legend>
            <p className="text-muted-foreground text-sm">
              Leave written field notes unchecked.
            </p>
            {objectives.map(
              (o) =>
                o.task === "dialog" && (
                  <label key={o.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={steps.some((s) => s.objectiveId === o.id)}
                      onChange={(e) => {
                        const add = e.target.checked;
                        change({
                          ...scene,
                          steps: add
                            ? [
                                ...steps,
                                {
                                  ...blankStep(o.id, "Choose a reply"),
                                  anchor: scene.briefing.anchor ?? "",
                                  line: o.description,
                                },
                              ]
                            : steps.filter((s) => s.objectiveId !== o.id),
                        });
                        select(add ? objectiveTab(o.id) : "briefing");
                      }}
                    />
                    <span className="truncate">
                      {o.id} · {stripHtmlPreview(o.description ?? "")}
                    </span>
                  </label>
                ),
            )}
          </fieldset>
        )}
        <div className="flex flex-wrap gap-1">
          {[
            ["briefing", "Briefing"],
            ...steps.map((s, i) => [
              objectiveTab(s.objectiveId),
              `${i + 1} · ${s.anchor || "Post"}`,
            ]),
            ["return", "Hand-in"],
          ].map(([key, title]) => (
            <Button
              key={key}
              size="sm"
              variant={tab === key ? "default" : "outline"}
              onClick={() => select(key ?? "briefing")}
            >
              {title}
            </Button>
          ))}
          <Button
            size="sm"
            variant="outline"
            disabled={!canAddStep || steps.length >= 50}
            onClick={addStep}
          >
            + Stop
          </Button>
        </div>
        <div className="grid gap-3 @xl:grid-cols-2">
          <div className="min-w-0">
            {!step && !returning && (
              <>
                {(!sharedContact || village?.id !== VILLAGE_SYNDICATE_ID) && (
                  <label>
                    Briefing speaker
                    <select
                      className={field}
                      value={scene.briefing.anchor ?? ""}
                      onChange={(e) => update({ anchor: e.target.value || undefined })}
                    >
                      <option value="">
                        {village?.id === VILLAGE_SYNDICATE_ID
                          ? "Choose a resident"
                          : `${officer?.post?.resident?.name ?? dutyOfficer.name} · Default officer`}
                      </option>
                      <ResidentOptions
                        anchors={anchors}
                        value={scene.briefing.anchor}
                      />
                    </select>
                  </label>
                )}
                {(sharedContact || scene.briefing.boardAnchor) && (
                  <label>
                    Crimes Board speaker
                    <select
                      className={field}
                      value={scene.briefing.boardAnchor ?? ""}
                      onChange={(e) => {
                        const boardAnchor = e.target.value || undefined;
                        change({
                          ...scene,
                          briefing: { ...scene.briefing, boardAnchor },
                        });
                        chooseLocation(boardAnchor ? VILLAGE_SYNDICATE_ID : "");
                      }}
                    >
                      <option value="">Standard quest in the Syndicate</option>
                      <ResidentOptions
                        anchors={board?.anchors ?? []}
                        value={scene.briefing.boardAnchor}
                      />
                    </select>
                  </label>
                )}
              </>
            )}
            {step && (
              <>
                {patrol && (
                  <p className="text-muted-foreground mb-2 text-sm">
                    Each attempt draws one sector. Place a resident at the same post key
                    on every listed map.
                  </p>
                )}
                <label>
                  Post
                  <select
                    className={field}
                    value={step.anchor}
                    onChange={(e) => update({ anchor: e.target.value })}
                  >
                    <option value="">Choose a post</option>
                    {step.anchor && !anchor && (
                      <option value={step.anchor}>{step.anchor} (missing)</option>
                    )}
                    {anchors.map((a) => (
                      <option key={a.key} value={a.key}>
                        {a.key} ·{" "}
                        {postResident(a.post, anchors)?.name ??
                          a.post?.prop ??
                          "Location"}
                      </option>
                    ))}
                  </select>
                </label>
                {((anchor?.post?.prop && !anchor.post.propOnVisit) ||
                  step.pendingProp) && (
                  <label>
                    While unfinished
                    <select
                      className={field}
                      value={step.pendingProp ?? ""}
                      onChange={(e) =>
                        update({
                          pendingProp: (e.target.value ||
                            undefined) as VillagePost["prop"],
                        })
                      }
                    >
                      <option value="">Use the map prop</option>
                      {Object.entries(villageScenery).map(([key, { label }]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {(battle || step.opponentName) && (
                  <label>
                    Single opponent’s name in battle
                    <input
                      className={field}
                      placeholder="Use the AI’s name"
                      value={step.opponentName ?? ""}
                      onChange={(e) =>
                        update({ opponentName: e.target.value || undefined })
                      }
                    />
                  </label>
                )}
                {((battle && resident?.npcPortrait) || step.opponentPortrait) && (
                  <label className="mb-2 flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={!!step.opponentPortrait}
                      onChange={(e) =>
                        update({
                          opponentPortrait: e.target.checked
                            ? resident?.npcPortrait
                            : undefined,
                          opponentName: e.target.checked
                            ? resident?.name
                            : step.opponentName,
                        })
                      }
                    />
                    {step.opponentPortrait &&
                    step.opponentPortrait !== resident?.npcPortrait
                      ? "Saved battle outfit differs from this post. Clear to replace it."
                      : `Copy ${resident?.name}’s name and outfit into this battle`}
                  </label>
                )}
                <label>
                  Map and travel prompt
                  <input
                    className={field}
                    value={step.label}
                    onChange={(e) => update({ label: e.target.value })}
                  />
                </label>
                {replies && (
                  <p className="text-muted-foreground mb-2 text-sm">
                    Select <strong>{step.objectiveId}</strong> in Quest Flow to edit the
                    player’s replies and their next objectives.
                  </p>
                )}
                <div className="flex gap-2">
                  <label className="grow">
                    {replies ? "Reply group label for screen readers" : "Action"}
                    <input
                      className={field}
                      value={step.action}
                      onChange={(e) => update({ action: e.target.value })}
                    />
                  </label>
                  {replies && !step.seconds ? null : (battle || lesson) &&
                    !step.seconds ? (
                    <span
                      className="self-end whitespace-nowrap"
                      title="Edit opponents and outcomes on the battle objective"
                    >
                      Starts combat
                    </span>
                  ) : pickup > 0 && !step.seconds ? (
                    <span
                      className="self-end whitespace-nowrap"
                      title="Edit the collection timer on this objective"
                    >
                      Collection · {pickup}s
                    </span>
                  ) : (
                    <label className="w-24" htmlFor={secondsId}>
                      Seconds
                      <NumberInput
                        id={secondsId}
                        className={field}
                        min={0}
                        max={300}
                        value={step.seconds}
                        onValueChange={(seconds) => update({ seconds })}
                      />
                    </label>
                  )}
                </div>
              </>
            )}
            {returning && (
              <>
                <label>
                  Return to
                  <select
                    className={field}
                    value={scene.handIn.objectiveId}
                    onChange={(e) =>
                      change({
                        ...scene,
                        handIn: { ...scene.handIn, objectiveId: e.target.value },
                      })
                    }
                  >
                    {!target && (
                      <option value={scene.handIn.objectiveId}>
                        Choose a village post
                      </option>
                    )}
                    {homeSteps.map((s) => (
                      <option key={s.objectiveId} value={s.objectiveId}>
                        {farm ? s.objectiveId : s.anchor || s.objectiveId}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Return prompt
                  <input
                    className={field}
                    value={scene.handIn.label}
                    onChange={(e) =>
                      change({
                        ...scene,
                        handIn: { ...scene.handIn, label: e.target.value },
                      })
                    }
                  />
                </label>
              </>
            )}
            <label>
              {target && !resident ? "Narration" : "Spoken line"}
              <textarea
                rows={3}
                className={field}
                value={dialogue.line}
                onChange={(e) => update({ line: e.target.value })}
              />
            </label>
            {step && ((!battle && !lesson && !replies) || step.followUp) && (
              <label>
                After the action (optional)
                <textarea
                  className={field}
                  value={step.followUp}
                  onChange={(e) => update({ followUp: e.target.value })}
                />
              </label>
            )}
            {step && (!patrol || step.escort || step.walkFrom) && (
              <fieldset>
                <label>
                  Walking visitor
                  <select
                    className={field}
                    value={step.escort?.from ?? ""}
                    onChange={(e) =>
                      update({
                        escort: e.target.value
                          ? { from: e.target.value, role: step.escort?.role ?? "guest" }
                          : undefined,
                        walkFrom: undefined,
                      })
                    }
                  >
                    <option value="">None</option>
                    <ResidentOptions
                      anchors={patrol ? [] : anchors}
                      value={step.escort?.from}
                      visitorStops={homeSteps}
                    />
                  </select>
                </label>
                {step.escort && (
                  <label>
                    Visitor’s role
                    <select
                      className={field}
                      value={step.escort.role}
                      onChange={(e) => {
                        if (step.escort)
                          update({
                            escort: {
                              from: step.escort.from,
                              role: e.target.value as typeof step.escort.role,
                            },
                          });
                      }}
                    >
                      <option value="guest">Follow and stay beside the speaker</option>
                      <option value="approach">
                        Follow until the conversation begins
                      </option>
                      <option value="lead">Lead the way to this post</option>
                      <option value="cart">Pull a cart to this post</option>
                    </select>
                  </label>
                )}
                {(step.onFoot || step.walkFrom) &&
                  !step.escort &&
                  !step.supportingCast?.some((actor) => actor.follow) && (
                    <>
                      <label>
                        Walk only from
                        <select
                          className={field}
                          value={step.walkFrom?.anchor ?? ""}
                          onChange={(e) =>
                            update({
                              walkFrom: e.target.value
                                ? { anchor: e.target.value }
                                : undefined,
                            })
                          }
                        >
                          <option value="">Any departure</option>
                          {step.walkFrom && !departures.has(step.walkFrom.anchor) && (
                            <option value={step.walkFrom.anchor}>
                              {step.walkFrom.anchor} (missing departure)
                            </option>
                          )}
                          {[...departures].map((key) => (
                            <option key={key} value={key}>
                              {key}
                            </option>
                          ))}
                        </select>
                      </label>
                      {step.walkFrom && (
                        <label htmlFor={distanceId}>
                          Maximum distance in hexes (0 for any distance)
                          <NumberInput
                            id={distanceId}
                            className={field}
                            min={0}
                            value={step.walkFrom.maxHexes ?? 0}
                            onValueChange={(value) => {
                              if (step.walkFrom)
                                update({
                                  walkFrom: {
                                    anchor: step.walkFrom.anchor,
                                    maxHexes: value || undefined,
                                  },
                                });
                            }}
                          />
                        </label>
                      )}
                    </>
                  )}
              </fieldset>
            )}
            <ConversationQuestions
              dialogue={dialogue}
              arrival={step ?? (returning ? scene.handIn : undefined)}
              visitor={!!step?.escort}
              update={(patch) =>
                update(
                  ("onFoot" in patch && !patch.onFoot) ||
                    patch.supportingCast?.some((a) => a.follow)
                    ? { ...patch, walkFrom: undefined }
                    : patch,
                )
              }
              prop={prop}
              setQuestion={step ? setQuestion : undefined}
            />
          </div>
          <div className="min-w-0">
            {location?.anchors && (
              <Button
                size="sm"
                className="mb-2"
                variant="outline"
                onClick={() => showPreview(!preview)}
              >
                {preview ? "Close 3D preview" : "Preview in 3D"}
              </Button>
            )}
            {preview && location?.anchors && (
              <PostPreview
                sector={location.sector}
                focus={focus ?? "officer"}
                escort={step?.escort}
                supportingCast={dialogue.supportingCast}
                pendingProp={pendingProp}
                visit={!!step}
                showDetail={
                  question !== undefined && !!step?.questions[question]?.showDetail
                }
              />
            )}
            <div className="space-y-2 rounded-xl border border-amber-300/50 bg-slate-950 p-4 text-amber-50">
              <div className="text-xs tracking-wider text-amber-200 uppercase">
                {anchor
                  ? `${location?.name} · ${anchor.x}, ${anchor.y}`
                  : patrol
                    ? (location?.name ?? "Field battle")
                    : "Mission Hall"}
              </div>
              <strong className="font-serif text-xl">
                {resident?.name ?? target?.label ?? focus ?? dutyOfficer.name}
              </strong>
              <p>{dialogue.line}</p>
              {dialogue.supportingCast?.length ? (
                <p>
                  With{" "}
                  {dialogue.supportingCast.map((actor) => actor.name).join(" and ")}
                </p>
              ) : null}
              {dialogue.questions.map((q, i) => (
                <details
                  key={i}
                  open={question === i}
                  onToggle={(e) => {
                    if (e.currentTarget.open) setQuestion(i);
                    else if (question === i) setQuestion(undefined);
                  }}
                >
                  <summary className="cursor-pointer text-amber-200">
                    {q.prompt}
                  </summary>
                  {q.answer}
                </details>
              ))}
              <div className="border-t border-amber-200/30 pt-2 text-amber-200">
                {replies ? (
                  replies.map(({ text, nextObjectiveId }, i) => (
                    <p className="wrap-anywhere" key={`${i}-${text}`}>
                      › {text || "Missing reply"} →{" "}
                      {nextObjectiveId || "Missing target"}
                    </p>
                  ))
                ) : (
                  <>
                    ›{" "}
                    {step
                      ? step.action + (seconds ? ` · ${seconds}s` : "")
                      : returning
                        ? "Collect reward"
                        : steps[0]?.label}
                  </>
                )}
              </div>
              {step?.followUp && <p>{step.followUp}</p>}
            </div>
            <p className="mt-3 font-semibold">Publication checks</p>
            {error && <p role="alert">{error.message}</p>}
            {problem && <p role="alert">{problem}</p>}
            {issue && (
              <p role="alert">
                {issueField} · {issue.message}
              </p>
            )}
            {data && !villages.length && (
              <p role="alert">Choose a playable home village.</p>
            )}
            {hasPosts &&
              villages.map((v) => (
                <p key={v.id}>
                  {v.name} ·{" "}
                  {encounterSectorProblem(objectives, v.sector) ??
                    missingPost(scene, v.anchors, v.id, fields) ??
                    "✓ Ready"}
                </p>
              ))}
            {data &&
              fieldMaps.map((m) => (
                <p key={m.id}>
                  {m.name} ·{" "}
                  {!m.anchors
                    ? "No published map."
                    : hasPosts
                      ? (missingFieldPost(scene, m.anchors, m.sector, fields) ??
                        "✓ Ready")
                      : "Choose posts to check."}
                </p>
              ))}
          </div>
        </div>
      </fieldset>
    </ContentBox>
  );
}

/** Preserve a missing speaker so editors can see which reference needs repair. */
function ResidentOptions({
  anchors,
  value,
  visitorStops,
}: {
  anchors: readonly { key: string; post?: VillagePost }[];
  value?: string;
  visitorStops?: VillageEncounter["steps"];
}) {
  const people = anchors.filter((a) => {
    const person = postResident(a.post, anchors);
    return visitorStops
      ? person?.onVisit && visitorStops.some((s) => s.anchor === a.key)
      : person;
  });
  return (
    <>
      {value && !people.some((a) => a.key === value) && (
        <option value={value}>{value} (missing resident)</option>
      )}
      {people.map((a) => (
        <option key={a.key} value={a.key}>
          {postResident(a.post, anchors)?.name} · {a.key}
        </option>
      ))}
    </>
  );
}

/** Mount the shared interactive map only on request. Typing dialogue keeps its camera and assets. */
function PostPreview({
  supportingCast,
  escort,
  sector,
  focus,
  pendingProp,
  visit,
  showDetail,
}: {
  sector: number;
  focus: string;
  supportingCast?: VillageEncounter["briefing"]["supportingCast"];
  escort?: VillageEncounter["steps"][number]["escort"];
  pendingProp?: VillagePost["prop"];
  visit: boolean;
  showDetail: boolean;
}) {
  const { data, error } = api.worldMap.getPackedSectorWindow.useQuery({
    sector,
    revalidate: true,
  });
  const { data: assets } = api.mapAsset.getAll.useQuery();
  const { data: terrains } = api.mapTerrain.getAll.useQuery();
  const center = data?.sectors.find((s) => s.sector === sector);
  const map = useMemo(() => center && unpackSectorMap(center.map), [center]);
  const focusPost = useMemo(
    () => ({ anchor: focus, pendingProp, visit, showDetail, supportingCast, escort }),
    [focus, pendingProp, visit, showDetail, supportingCast, escort],
  );
  const decorationAssets = useMemo(() => mergeDecorationAssets(assets ?? []), [assets]);
  const terrainRegistry = useMemo(() => mergeTerrainSpecs(terrains ?? []), [terrains]);
  if (!map || !center)
    return <p>{error?.message ?? (data ? "No published map." : "Loading map…")}</p>;
  return (
    <SectorPreview
      focusPost={focusPost}
      sector={sector}
      map={map}
      structures={center.structures}
      globalTileType={center.globalTileType}
      villageType={center.villageType}
      decorationAssets={decorationAssets}
      terrainRegistry={terrainRegistry}
    />
  );
}

/** Questions are optional follow-ups for both assignments and visits. Only staged work can frame a prop. */
function ConversationQuestions({
  dialogue,
  arrival,
  visitor,
  update,
  prop,
  setQuestion,
}: {
  dialogue: Pick<VillageEncounter["handIn"], "questions" | "supportingCast">;
  arrival?: Pick<VillageEncounter["handIn"], "onFoot">;
  visitor?: boolean;
  update: (
    patch: Partial<typeof dialogue & Pick<VillageEncounter["handIn"], "onFoot">>,
  ) => void;
  prop?: { closeUp?: boolean; label: string };
  setQuestion?: (index?: number) => void;
}) {
  const guests = dialogue.supportingCast ?? [];
  const escorted = visitor || guests.some((guest) => guest.follow);
  const capacity = visitor ? 1 : 2;
  const editGuest = (index: number, patch: Partial<(typeof guests)[number]>) =>
    update({
      supportingCast: guests.map((actor, i) =>
        i === index ? { ...actor, ...patch } : actor,
      ),
    });
  const updateQuestion = (
    index: number,
    patch: Partial<(typeof dialogue.questions)[number]>,
  ) =>
    update({
      questions: dialogue.questions.map((q, i) =>
        i === index ? { ...q, ...patch } : q,
      ),
    });
  return (
    <>
      {arrival && (
        <label className="mb-2 flex items-center gap-2">
          <input
            type="checkbox"
            checked={!!arrival.onFoot || escorted}
            disabled={escorted}
            onChange={(e) => update({ onFoot: e.target.checked || undefined })}
          />
          {escorted
            ? "Following characters require a walking route"
            : "Guide the player here on foot in World Centric"}
        </label>
      )}
      <details className="mb-2 rounded border p-2" open={guests.length > 0}>
        <summary className="cursor-pointer font-semibold">
          Supporting cast ({guests.length}/{capacity})
        </summary>
        <p className="text-muted-foreground text-sm">
          These characters stand beside the speaker during this conversation. The
          speaker delivers the lines.
        </p>
        {guests.map((actor, index) => (
          <div className="mt-2 grid grid-cols-2 gap-2 border-t pt-2" key={index}>
            <label className="col-span-2">
              Character name
              <input
                className={field}
                value={actor.name}
                onChange={(e) => editGuest(index, { name: e.target.value })}
              />
            </label>
            {arrival && (
              <label className="col-span-2 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={!!actor.follow}
                  onChange={(e) =>
                    editGuest(index, { follow: e.target.checked || undefined })
                  }
                />
                Walk with the player to this post
              </label>
            )}
            <label>
              Appearance
              <select
                className={field}
                value={actor.gender}
                onChange={(e) =>
                  editGuest(index, {
                    gender: e.target.value === "Female" ? "Female" : "Male",
                  })
                }
              >
                <option>Male</option>
                <option>Female</option>
              </select>
            </label>
            <label>
              Clothing
              <select
                className={field}
                value={starterClothingPalettes.findIndex(
                  ({ clothing: c }) =>
                    c.top === actor.clothing.top &&
                    c.trousers === actor.clothing.trousers &&
                    c.footwear === actor.clothing.footwear,
                )}
                onChange={(e) =>
                  editGuest(index, {
                    clothing:
                      starterClothingPalettes[Number(e.target.value)]?.clothing ??
                      actor.clothing,
                  })
                }
              >
                <option value="-1" disabled>
                  Custom
                </option>
                {starterClothingPalettes.map(({ name }, i) => (
                  <option key={name} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <div className="col-span-2">
              <ResidentOutfit
                key={actor.npcPortrait}
                field={field}
                portrait={actor.npcPortrait}
                onChange={(npcPortrait) => editGuest(index, { npcPortrait })}
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                update({
                  supportingCast:
                    guests.length === 1
                      ? undefined
                      : guests.filter((_, i) => i !== index),
                })
              }
            >
              Remove character
            </Button>
          </div>
        ))}
        {guests.length < capacity && (
          <Button
            type="button"
            className="mt-2"
            size="sm"
            variant="outline"
            onClick={() =>
              update({
                supportingCast: [
                  ...guests,
                  {
                    name: "",
                    gender: "Female",
                    clothing: starterClothingPalettes[0].clothing,
                  },
                ],
              })
            }
          >
            Add character
          </Button>
        )}
      </details>
      {dialogue.questions.map((q, i) => (
        <div className="mb-1 rounded border p-2" key={i}>
          <label>
            Player question
            <input
              className={field}
              value={q.prompt}
              onChange={(e) => updateQuestion(i, { prompt: e.target.value })}
            />
          </label>
          <label>
            Reply
            <textarea
              className={field}
              value={q.answer}
              onChange={(e) => updateQuestion(i, { answer: e.target.value })}
            />
          </label>
          {setQuestion && (prop?.closeUp || q.showDetail) && (
            <label className="mb-2 flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!q.showDetail}
                onChange={(e) =>
                  updateQuestion(i, { showDetail: e.target.checked || undefined })
                }
              />
              {prop?.closeUp
                ? `Show a close-up during the reply · ${prop.label}`
                : "Show a close-up during the reply (unavailable at this post)"}
            </label>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setQuestion?.(undefined);
              update({ questions: dialogue.questions.filter((_, n) => n !== i) });
            }}
          >
            Remove question
          </Button>
        </div>
      ))}
      <Button
        size="sm"
        variant="outline"
        disabled={dialogue.questions.length >= 9}
        onClick={() =>
          update({
            questions: [...dialogue.questions, { prompt: "", answer: "" }],
          })
        }
      >
        + Optional question
      </Button>
    </>
  );
}

/** Editing a resident's lines never rewires the objective graph. */
export function PostDialogueEditor({
  quest,
  disabled,
  change,
}: {
  quest: ZodQuestFormType;
  disabled: boolean;
  change: (scene?: PostDialogue) => void;
}) {
  const { postDialogue: scene, objectives } = quest.content;
  const [tab, select] = useState("briefing");
  const [villageId, chooseVillage] = useState("");
  const [preview, showPreview] = useState(false);
  const { data, error } = api.worldMap.encounterPosts.useQuery(undefined, {
    enabled: !!scene && !scene.meeting,
    refetchOnWindowFocus: "always",
  });
  if (
    isPetTaskQuestType(quest.questType) ||
    quest.questType === "special" ||
    quest.questType === "overworld" ||
    scene?.meeting?.reader
  )
    return (
      <PrivateReader
        objectives={objectives}
        scene={scene}
        disabled={disabled}
        change={change}
      />
    );
  if (
    scene?.meeting ||
    (quest.questType === "event" && !scene && !supportsResidentBriefing(quest))
  )
    return <EventMeeting scene={scene} disabled={disabled} change={change} />;
  const starter = quest.questType === "starter";
  const topics = objectives.map(({ id }) => {
    const saved = scene?.topics.find((t) => t.objectiveId === id);
    return saved && "line" in saved ? saved : { ...blank, objectiveId: id, label: "" };
  });
  if (!scene)
    return (
      <ContentBox title="Resident dialogue" initialBreak>
        <div className="flex flex-wrap items-center justify-between gap-2 p-3">
          <p>
            Let players visit a resident for optional conversations. Progress and
            rewards stay on the quest card.
          </p>
          {(quest.questType === "story" || quest.questType === "pvp") &&
            quest.consecutiveObjectives &&
            !quest.teamEnabled &&
            objectives.some(isReaderChoice) && (
              <Button disabled={disabled} onClick={() => change(newReader())}>
                Add private speaker
              </Button>
            )}
          {(quest.questType !== "story" || supportsResidentBriefing(quest)) &&
            quest.questType !== "medical" && (
              <Button
                disabled={disabled || !topics.length}
                onClick={() => {
                  select("briefing");
                  change({
                    briefing: { ...blank, anchor: "" },
                    topics: starter ? [] : topics,
                    ending: starter ? undefined : { ...blank, label: "" },
                  });
                }}
              >
                Add conversation
              </Button>
            )}
          {quest.consecutiveObjectives &&
            LOCAL_GREETING_QUEST_TYPES.includes(quest.questType) && (
              <Button
                variant="outline"
                disabled={disabled || !objectives.length}
                onClick={() => {
                  select(objectiveTab(objectives[0]?.id ?? ""));
                  change({ topics: [] });
                }}
              >
                Add local greetings
              </Button>
            )}
        </div>
      </ContentBox>
    );
  const villages =
    data?.villages.filter((v) =>
      scene.briefing
        ? usesEncounterPosts(quest.requiredVillage, scene, v)
        : !quest.requiredVillage || v.id === quest.requiredVillage,
    ) ?? [];
  const board = data?.villages.find((v) => v.id === VILLAGE_SYNDICATE_ID);
  const village = villages.find((v) => v.id === villageId) ?? villages[0];
  const local = !scene.briefing;
  const selected = topics.find((t) => objectiveTab(t.objectiveId) === tab);
  const activeTab =
    selected?.objectiveId ??
    (local ? (scene.topics[0]?.objectiveId ?? topics[0]?.objectiveId) : undefined);
  const current = scene.topics.find((t) => t.objectiveId === activeTab);
  const topic = topics.find((t) => t.objectiveId === activeTab);
  const greetings = current && "greetings" in current ? current.greetings : [];
  const greeting = greetings.find((g) => g.villageId === village?.id);
  const staleGreetings = greetings.filter(
    (g) => quest.requiredVillage && g.villageId !== quest.requiredVillage,
  );
  const anchor = local ? greeting?.anchor : briefingAnchor(scene, village?.id);
  const ending = tab === "ending";
  const dialogue =
    topic ?? (ending ? (scene.ending ?? { ...blank, label: "" }) : scene.briefing);
  const saveGreetings = (rows: typeof greetings) => {
    if (!topic) return;
    const next = [...scene.topics];
    const index = current ? next.indexOf(current) : next.length;
    if (rows.length) next[index] = { objectiveId: topic.objectiveId, greetings: rows };
    else next.splice(index, 1);
    change({ ...scene, topics: next });
  };
  const updateGreeting = (key: string, line: string) => {
    if (!village) return;
    const rows = greetings.filter((g) => g !== greeting);
    if (key) rows.push({ villageId: village.id, anchor: key, line });
    saveGreetings(rows);
  };
  const update = (patch: Partial<NonNullable<PostDialogue["ending"]>>) => {
    const hasText = (t: NonNullable<PostDialogue["ending"]>) =>
      !starter ||
      !!(t.label || t.line || t.questions.length || t.supportingCast?.length);
    if (topic)
      change({
        ...scene,
        topics: topics
          .map((t) => (t === topic ? { ...t, ...patch } : t))
          .filter(hasText),
      });
    else if (ending) {
      const last = { ...blank, label: "", ...scene.ending, ...patch };
      change({ ...scene, ending: hasText(last) ? last : undefined });
    } else if (scene.briefing)
      change({ ...scene, briefing: { ...scene.briefing, ...patch } });
  };
  const problem =
    encounterProblem(quest) ?? postDialogue.safeParse(scene).error?.issues[0]?.message;
  const speaker = (key: "anchor" | "boardAnchor", location: typeof village) => {
    const value = local ? greeting?.anchor : scene.briefing?.[key];
    return (
      <label>
        {key === "anchor" ? "Resident post" : "Syndicate post"}
        <select
          className={field}
          value={value ?? ""}
          onChange={(e) => {
            if (!scene.briefing)
              return updateGreeting(e.target.value, greeting?.line ?? "");
            change({
              ...scene,
              briefing: {
                ...scene.briefing,
                [key]: e.target.value || (key === "anchor" ? "" : undefined),
              },
            });
          }}
        >
          <option value="">
            {local
              ? "No greeting here"
              : key === "anchor"
                ? "Choose a resident"
                : "No Syndicate visit"}
          </option>
          <ResidentOptions
            value={value}
            anchors={
              location?.anchors.filter(
                (a) => a.post?.resident && !a.post.resident.onVisit,
              ) ?? []
            }
          />
        </select>
      </label>
    );
  };
  return (
    <ContentBox title="Resident dialogue" initialBreak>
      <fieldset className="@container space-y-3 p-3" disabled={disabled}>
        {FIELD_READER_QUEST_TYPES.includes(quest.questType) && local ? (
          <FieldReaderEditor
            objectives={objectives}
            value={scene.field}
            update={(reader) => change({ ...scene, field: reader })}
          />
        ) : (
          scene.field && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => change({ ...scene, field: undefined })}
            >
              Remove field reader
            </Button>
          )
        )}
        <div className="flex flex-wrap gap-2">
          {!local && (
            <Button
              size="sm"
              variant={!topic && !ending ? "default" : "outline"}
              onClick={() => select("briefing")}
            >
              Briefing
            </Button>
          )}
          {topics.map((t, i) => (
            <Button
              key={t.objectiveId}
              size="sm"
              variant={topic === t ? "default" : "outline"}
              onClick={() => select(objectiveTab(t.objectiveId))}
            >
              {i + 1} · {local ? t.objectiveId : t.label || "Topic"}
            </Button>
          ))}
          {!local && (
            <Button
              size="sm"
              variant={ending ? "default" : "outline"}
              onClick={() => select("ending")}
            >
              Ending
            </Button>
          )}
          <Button
            className="ml-auto"
            size="sm"
            variant="outline"
            onClick={() => {
              if (
                window.confirm(
                  "Remove this conversation from the draft? Objectives will remain.",
                )
              )
                change();
            }}
          >
            Remove dialogue
          </Button>
        </div>
        <div className="grid gap-3 @2xl:grid-cols-2">
          <div className="min-w-0">
            {local ? (
              <>
                <p>{objectives.find((o) => o.id === activeTab)?.description}</p>
                {topic && village && speaker("anchor", village)}
                {staleGreetings.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1">
                    {staleGreetings.map((g) => (
                      <Button
                        key={g.villageId}
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          saveGreetings(greetings.filter((row) => row !== g))
                        }
                      >
                        Remove greeting in{" "}
                        {data?.villages.find((v) => v.id === g.villageId)?.name ??
                          g.villageId}
                      </Button>
                    ))}
                  </div>
                )}
                {greeting && (
                  <label>
                    Greeting in {village?.name}
                    <textarea
                      rows={3}
                      className={field}
                      value={greeting.line}
                      onChange={(e) => updateGreeting(greeting.anchor, e.target.value)}
                    />
                  </label>
                )}
              </>
            ) : (
              dialogue && (
                <>
                  {starter && <p>Leave a topic or ending blank to omit it.</p>}
                  {"label" in dialogue ? (
                    <label>
                      {topic
                        ? objectives.find((o) => o.id === topic.objectiveId)
                            ?.description
                        : "After completing all objectives"}
                      <input
                        aria-label="Visit label"
                        className={field}
                        value={dialogue.label}
                        placeholder="Visit label"
                        onChange={(e) => update({ label: e.target.value })}
                      />
                    </label>
                  ) : (
                    <>
                      {speaker(
                        "anchor",
                        !quest.requiredVillage && village?.id === VILLAGE_SYNDICATE_ID
                          ? villages[0]
                          : village,
                      )}
                      {(!quest.requiredVillage || scene.briefing?.boardAnchor) &&
                        speaker("boardAnchor", board)}
                    </>
                  )}
                  <label>
                    Spoken line
                    <textarea
                      rows={3}
                      className={field}
                      value={dialogue.line}
                      onChange={(e) => update({ line: e.target.value })}
                    />
                  </label>
                  <ConversationQuestions
                    dialogue={dialogue}
                    arrival={ending ? (scene.ending ?? {}) : undefined}
                    update={update}
                  />
                </>
              )
            )}
          </div>
          <div className="min-w-0 space-y-2">
            <label>
              Rehearse in
              <select
                className={field}
                value={village?.id ?? ""}
                onChange={(e) => chooseVillage(e.target.value)}
              >
                {villages.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            {village && anchor && !missingPost(scene, village.anchors, village.id) && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => showPreview(!preview)}
                >
                  {preview ? "Close 3D preview" : "Preview in 3D"}
                </Button>
                {preview && (
                  <PostPreview
                    sector={village.sector}
                    focus={anchor}
                    supportingCast={dialogue?.supportingCast}
                    visit={false}
                    showDetail={false}
                  />
                )}
              </>
            )}
            <p className="font-semibold">Publication checks</p>
            {(error || problem) && <p role="alert">{error?.message ?? problem}</p>}
            {data && !villages.length && (
              <p role="alert">Choose a playable home village.</p>
            )}
            {villages.map((v) => {
              const issue = missingPost(scene, v.anchors, v.id);
              if (!issue && (error || problem)) return null;
              return (
                <p key={v.id}>
                  {v.name} · {issue ?? "✓ Ready"}
                </p>
              );
            })}
          </div>
        </div>
      </fieldset>
    </ContentBox>
  );
}

function FieldReaderEditor({
  objectives,
  value,
  update,
}: {
  objectives: ZodQuestFormType["content"]["objectives"];
  value: PostDialogue["field"];
  update: (reader?: PostDialogue["field"]) => void;
}) {
  const arrivals = fieldReaderStops(objectives);
  if (!arrivals.length && !value) return null;
  const stops = readerArrivals(value);
  const setArrival = (index: number, id: string) => {
    const next = [...stops];
    next[index] = id;
    const ids = [...new Set(next.filter(Boolean))];
    update(
      ids[0]
        ? {
            after: ids.length === 1 ? ids[0] : ids,
            resident: value?.resident ?? {
              ...dutyOfficer,
              name: "Reader",
              role: "Guide",
              greeting: "Your letter is ready.",
            },
          }
        : undefined,
    );
  };
  const edit = (patch: Partial<NonNullable<VillagePost["resident"]>>) => {
    if (value) update({ ...value, resident: { ...value.resident, ...patch } });
  };
  return (
    <div className="rounded border p-2">
      {[...stops, ...(arrivals.some((a) => !stops.includes(a.id)) ? [""] : [])].map(
        (id, i) => (
          <label key={id}>
            {i === 0
              ? "Field reader after arrival"
              : id
                ? "Reader stop"
                : "Add another arrival"}
            <select
              className={field}
              value={id}
              onChange={(e) => setArrival(i, e.target.value)}
            >
              <option value="">
                {!id && stops.length
                  ? "Choose an arrival"
                  : stops.length > 1
                    ? "Remove this stop"
                    : "No field reader"}
              </option>
              {id && !arrivals.some((o) => o.id === id) && (
                <option value={id}>{id} (missing arrival)</option>
              )}
              {arrivals
                .filter((o) => o.id === id || !stops.includes(o.id))
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.id} · {stripHtmlPreview(o.description ?? "")}
                  </option>
                ))}
            </select>
          </label>
        ),
      )}
      {value && (
        <>
          <p className="mb-2">
            After a move or a required victory, this reader presents letters beside the
            saved tile. Home greetings stay with their residents.
          </p>
          <ReaderDetails resident={value.resident} edit={edit} />
        </>
      )}
    </div>
  );
}

/** The chosen placement supplies both the speaker and the travel link. */
function EventMeeting({
  scene,
  disabled,
  change,
}: {
  scene?: PostDialogue;
  disabled: boolean;
  change: (scene?: PostDialogue) => void;
}) {
  const { data, error } = api.overworldAi.getAllPlacementNames.useQuery();
  const options = data?.filter((p) => p.meeting) ?? [];
  const meeting = scene?.meeting;
  const placement = data?.find((p) => p.id === meeting?.placementId);
  const current = placement?.meeting;
  // A field visit requires the saved tile as well as the placement ID.
  const stale =
    meeting &&
    (!current ||
      current.sector !== meeting.sector ||
      current.longitude !== meeting.longitude ||
      current.latitude !== meeting.latitude);
  return (
    <ContentBox title="Map conversation" initialBreak>
      <div className="p-3">
        <p>
          Let players answer from the Logbook or visit a friendly character. The
          character keeps their usual work.
        </p>
        <label className="block">
          Stationary character
          <select
            className={field}
            disabled={disabled || !data}
            value={stale ? "saved" : meeting ? `placement:${meeting.placementId}` : ""}
            onChange={(e) => {
              const place = options.find(
                (p) => `placement:${p.id}` === e.target.value,
              )?.meeting;
              change(
                place
                  ? {
                      topics: [],
                      meeting: { label: "Discuss this event", ...meeting, ...place },
                    }
                  : undefined,
              );
            }}
          >
            <option value="">None</option>
            {stale && (
              <option value="saved" disabled>
                {placement?.label ?? meeting.placementId} (
                {!data ? "saved" : current ? "moved" : "unavailable"})
              </option>
            )}
            {options.map((p) => (
              <option key={p.id} value={`placement:${p.id}`}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        {error && <p role="alert">Could not load map characters.</p>}
        {!meeting && (
          <div className="flex flex-wrap gap-2">
            <Button disabled={disabled} onClick={() => change(newReader())}>
              Add private speaker
            </Button>
            <Button
              disabled={disabled}
              variant="outline"
              onClick={() => change({ topics: [] })}
            >
              Add local greetings
            </Button>
          </div>
        )}
        {meeting && (
          <>
            <label className="block">
              Conversation button
              <input
                className={field}
                disabled={disabled}
                maxLength={100}
                value={meeting.label}
                onChange={(e) =>
                  change({ topics: [], meeting: { ...meeting, label: e.target.value } })
                }
              />
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!meeting.prop}
                disabled={disabled}
                onChange={(e) =>
                  change({
                    topics: [],
                    meeting: {
                      ...meeting,
                      prop: e.target.checked ? "campfire" : undefined,
                    },
                  })
                }
              />
              Light a campfire beside the character
            </label>
          </>
        )}
      </div>
    </ContentBox>
  );
}

function ReaderDetails({
  resident,
  edit,
}: {
  resident: ReaderVisit["reader"]["resident"];
  edit: (patch: Partial<ReaderVisit["reader"]["resident"]>) => void;
}) {
  return (
    <>
      <div className="grid gap-2 @2xl:grid-cols-2">
        <label>
          Reader name
          <input
            className={field}
            maxLength={100}
            value={resident.name}
            onChange={(e) => edit({ name: e.target.value })}
          />
        </label>
        <label>
          Reader role
          <input
            className={field}
            maxLength={100}
            value={resident.role}
            onChange={(e) => edit({ role: e.target.value })}
          />
        </label>
      </div>
      <label>
        Reader greeting
        <textarea
          className={field}
          maxLength={1200}
          value={resident.greeting}
          onChange={(e) => edit({ greeting: e.target.value })}
        />
      </label>
      <ResidentOutfit
        key={resident.npcPortrait}
        field={field}
        portrait={resident.npcPortrait}
        onChange={(npcPortrait) => edit({ npcPortrait })}
      />
    </>
  );
}

function newSpeaker(): ReaderVisit {
  return {
    label: "Visit the speaker",
    sector: 1,
    longitude: 10,
    latitude: 10,
    reader: {
      side: 0,
      resident: {
        ...dutyOfficer,
        name: "Guide",
        role: "Guide",
        greeting: "What have you learned?",
      },
    },
  };
}

function newReader(): PostDialogue {
  return { topics: [], meeting: newSpeaker() };
}

/** Branches share the main speaker until the author assigns a choice to a different post. */
function PrivateReader({
  objectives,
  scene,
  disabled,
  change,
}: {
  objectives: AllObjectivesType[];
  scene?: PostDialogue;
  disabled: boolean;
  change: (scene?: PostDialogue) => void;
}) {
  const meeting = scene?.meeting;
  const speakers = meeting?.speakers ?? [];
  const choices = objectives.filter(isReaderChoice);
  const choiceIds = new Set(choices.map((o) => o.id));
  const free = choices.filter(
    (o) => !speakers.some((s) => s.objectives.includes(o.id)),
  );
  const last = free.at(-1);
  const update = (patch: Partial<NonNullable<PostDialogue["meeting"]>>) => {
    if (meeting) change({ topics: [], meeting: { ...meeting, ...patch } });
  };
  return (
    <ContentBox title="Map conversation" initialBreak>
      <fieldset disabled={disabled} className="@container min-w-0 space-y-3 p-3">
        <p>Players can answer in the Logbook or visit the speaker on the map.</p>
        {!meeting?.reader ? (
          <Button onClick={() => change(newReader())}>Add speaker</Button>
        ) : (
          <>
            <SpeakerFields
              meeting={{ ...meeting, reader: meeting.reader }}
              update={update}
            />
            {speakers.map((speaker, i) => {
              const missing = speaker.objectives.filter((id) => !choiceIds.has(id));
              const replace = (patch: Partial<typeof speaker>) =>
                update({
                  speakers: speakers.map((s, j) => (j === i ? { ...s, ...patch } : s)),
                });
              return (
                <details key={i} className="border-t pt-2">
                  <summary className="cursor-pointer font-semibold">
                    {speaker.reader.resident.name} · {speaker.label} (
                    {speaker.objectives.length})
                    {missing.length > 0 && " · Missing choice"}
                  </summary>
                  <p>
                    Choose the conversations at this post. Leave the rest with{" "}
                    {meeting.reader?.resident.name}.
                  </p>
                  {choices.map((o) => {
                    const assigned = speaker.objectives.includes(o.id);
                    return (
                      <label key={o.id} className="flex items-center gap-2 py-1">
                        <input
                          type="checkbox"
                          checked={assigned}
                          disabled={
                            !assigned && (!free.includes(o) || free.length <= 1)
                          }
                          onChange={() =>
                            replace({
                              objectives: assigned
                                ? speaker.objectives.filter((id) => id !== o.id)
                                : [...speaker.objectives, o.id],
                            })
                          }
                        />
                        <span className="truncate">
                          {o.id} · {stripHtmlPreview(o.description ?? "")}
                        </span>
                      </label>
                    );
                  })}
                  {missing.map((id) => (
                    <Button
                      key={id}
                      variant="outline"
                      size="sm"
                      className="h-auto break-all whitespace-normal"
                      onClick={() =>
                        replace({
                          objectives: speaker.objectives.filter((o) => o !== id),
                        })
                      }
                    >
                      Remove missing choice {id}
                    </Button>
                  ))}
                  <SpeakerFields meeting={speaker} update={replace} />
                  <Button
                    variant="outline"
                    onClick={() =>
                      update({
                        speakers:
                          speakers.length > 1
                            ? speakers.filter((_, j) => j !== i)
                            : undefined,
                      })
                    }
                  >
                    Return choices to main speaker
                  </Button>
                </details>
              );
            })}
            {last && free.length > 1 && speakers.length < 20 && (
              <Button
                variant="outline"
                onClick={() =>
                  update({
                    speakers: [
                      ...speakers,
                      {
                        ...newSpeaker(),
                        sector: meeting.sector,
                        objectives: [last.id],
                      },
                    ],
                  })
                }
              >
                Add another speaker
              </Button>
            )}
            <Button variant="outline" onClick={() => change()}>
              {speakers.length ? "Remove all speakers" : "Remove speaker"}
            </Button>
          </>
        )}
      </fieldset>
    </ContentBox>
  );
}

function SpeakerFields({
  meeting,
  update,
}: {
  meeting: ReaderVisit;
  update: (patch: Partial<ReaderVisit>) => void;
}) {
  const speakerId = useId();
  const { reader } = meeting;
  return (
    <>
      <label className="block">
        Visit button
        <input
          className={field}
          maxLength={100}
          value={meeting.label}
          onChange={(e) => update({ label: e.target.value })}
        />
      </label>
      <div className="grid grid-cols-2 gap-2 @2xl:grid-cols-4">
        {(
          [
            ["sector", MAP_SECTOR_ID_MAX],
            ["longitude", SECTOR_MAP_MAX_DIMENSION - 1],
            ["latitude", SECTOR_MAP_MAX_DIMENSION - 1],
            ["side", villagePost.shape.side.maxValue],
          ] as const
        ).map(([key, max]) => {
          const value = key === "side" ? reader.side : meeting[key];
          return (
            <label key={key} htmlFor={`${speakerId}-${key}`}>
              <span className="capitalize">{key}</span>
              <NumberInput
                id={`${speakerId}-${key}`}
                aria-describedby={
                  Number.isNaN(value) ? `${speakerId}-${key}-error` : undefined
                }
                min={0}
                max={max ?? undefined}
                className={field}
                value={value}
                onValueChange={(next) =>
                  update(
                    key === "side"
                      ? { reader: { ...reader, side: next } }
                      : { [key]: next },
                  )
                }
              />
              {Number.isNaN(value) && (
                <span id={`${speakerId}-${key}-error`} role="alert">
                  Enter a whole number from 0 to {max}.
                </span>
              )}
            </label>
          );
        })}
      </div>
      <label className="block">
        At the speaker’s side
        <select
          className={field}
          value={reader.prop ?? ""}
          onChange={(e) =>
            update({
              reader: {
                ...reader,
                prop: (e.target.value || undefined) as VillagePost["prop"],
              },
            })
          }
        >
          <option value="">No prop</option>
          {Object.entries(villageScenery).map(([id, p]) => (
            <option key={id} value={id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <ReaderDetails
        resident={reader.resident}
        edit={(patch) =>
          update({
            reader: { ...reader, resident: { ...reader.resident, ...patch } },
          })
        }
      />
    </>
  );
}
