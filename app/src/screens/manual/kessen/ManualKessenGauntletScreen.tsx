"use client";

import { Plus, Save, Trash2 } from "lucide-react";
import { nanoid } from "nanoid";
import type { Dispatch, SetStateAction } from "react";
import { useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput, validateNumberInputs } from "@/components/ui/number-input";
import { KESSEN_CIRCUIT_PIN_BOUNDS, KessenTiers } from "@/drizzle/constants";
import { useKessenGauntlet } from "@/hooks/kessen/useKessenGauntlet";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useRequireRole } from "@/hooks/useRequireRole";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import Accordion from "@/layout/Accordion";
import ContentBox from "@/layout/ContentBox";
import { EnumField, Field } from "@/layout/cardEditorFields";
import { EditorQueryFeedback } from "@/layout/EditorQueryFeedback";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import Image from "@/layout/Image";
import { CircuitMap } from "@/layout/kessen/hub/CircuitMap";
import { KESSEN_IMAGES } from "@/layout/kessen/kessenArt";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { SearchSelect } from "@/layout/SearchSelect";
import { catalogById, starterDeck, validateDeck } from "@/libs/kessen/deck";
import {
  EMPTY_KESSEN_GAUNTLET,
  gauntletChapters,
  gauntletNpcs,
} from "@/libs/kessen/gauntlet";
import { canChangeContent } from "@/utils/permissions";
import { readUploadResult, showUploadError } from "@/utils/uploadResult";
import { UploadButton } from "@/utils/uploadthing";
import type { KessenCatalog, KessenCircuitEntry } from "@/validators/kessen";
import type {
  GauntletChapter,
  GauntletRewards,
  KessenGauntletConfiguration,
  KessenGauntletOpponent,
} from "@/validators/kessenGauntlet";
import {
  kessenGauntletConfigurationSchema,
  kessenGauntletImageSchema,
} from "@/validators/kessenGauntlet";

/** Staff controls for Circuit artwork, map placement and Gauntlet decks. */
export function ManualKessenGauntletScreen() {
  const { hasAccess } = useRequireRole(canChangeContent);
  const [reload, setReload] = useState(0);
  const query = api.kessenGauntlet.get.useQuery(undefined, {
    enabled: hasAccess,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const catalog = api.kessen.getCatalog.useQuery(undefined, { enabled: hasAccess });
  if (!hasAccess || query.isPending || catalog.isPending)
    return <Loader explanation="Loading Gauntlet" />;
  if (!query.data || !catalog.data)
    return (
      <EditorQueryFeedback
        label="Gauntlet"
        subtitle="Kessen"
        backHref="/manual"
        isError={query.isError || catalog.isError}
        isFetching={query.isFetching || catalog.isFetching}
        onRetry={() => {
          void query.refetch();
          void catalog.refetch();
        }}
      />
    );
  return (
    <GauntletEditor
      key={`${query.data.revision}-${reload}`}
      data={query.data}
      catalog={catalog.data}
      onReload={async () => {
        const result = await query.refetch();
        if (!result.isError) setReload((current) => current + 1);
      }}
    />
  );
}

function GauntletEditor({
  data,
  catalog,
  onReload,
}: {
  data: {
    revision: number;
    configuration: KessenGauntletConfiguration;
    ais: {
      userId: string;
      username: string;
      avatar: string | null;
      npcTitle: string;
    }[];
  };
  catalog: KessenCatalog;
  onReload: () => Promise<void>;
}) {
  const actionFeedback = useMutationFeedback();
  const [maps, setMaps] = useState(() => gauntletChapters(data.configuration));
  const [selected, setSelected] = useState(0);
  const draft = maps[selected]!;
  const setDraft: Dispatch<SetStateAction<GauntletChapter>> = (change) =>
    setMaps((all) =>
      all.map((map, i) =>
        i !== selected ? map : typeof change === "function" ? change(map) : change,
      ),
    );
  const selectChapter = (index: number) => {
    setSelected(index);
    setOpenOpponent("");
    setMessage(null);
  };
  const moveChapter = (index: number) => {
    const next = [...maps];
    next.splice(selected, 1);
    next.splice(index, 0, draft);
    setMaps(next);
    selectChapter(index);
  };
  const [message, setMessage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [openOpponent, setOpenOpponent] = useState("");
  const opponentsRef = useRef<HTMLDivElement>(null);
  const save = useKessenGauntlet();
  const busy = save.isPending || uploading || reloading;
  const dirty =
    JSON.stringify(maps) !== JSON.stringify(gauntletChapters(data.configuration));
  const { confirmDiscard, dialog } = useUnsavedChangesGuard(dirty);
  const updateOpponent = (index: number, patch: Partial<KessenGauntletOpponent>) =>
    setDraft((current) => ({
      ...current,
      opponents: current.opponents.map((opponent, at) =>
        at === index ? { ...opponent, ...patch } : opponent,
      ),
    }));
  const roster = gauntletNpcs(draft, data.ais, catalog.cards);
  const preview: KessenCircuitEntry[] = roster.map((npc) => ({
    key: npc.key,
    name: npc.name,
    title: npc.title,
    location: npc.location,
    image: npc.image,
    faction: npc.faction,
    boss: npc.boss,
    champion: npc.champion,
    tier: npc.standard.tier,
    ascendedTier: npc.ascended?.tier ?? null,
    lockReason: null,
    ascendedLockReason: null,
    wins: 0,
    firstWinAt: null,
    ascendedFirstWinAt: null,
    firstWinPreview: [],
    houseRule: null,
    teaches: [],
    recommendedLesson: null,
    position: npc.position,
  }));
  const addOpponent = () => {
    const ai = data.ais.find(
      (entry) => !draft.opponents.some((opponent) => opponent.aiId === entry.userId),
    );
    if (!ai) return;
    setOpenOpponent(String(draft.opponents.length));
    const deck = starterDeck("AKIKAZE");
    setDraft((current) => ({
      ...current,
      opponents: [
        ...current.opponents,
        {
          id: nanoid(),
          aiId: ai.userId,
          location: "Circuit table",
          tier: "GENIN",
          x: 50,
          y: 50,
          leaderId: deck.leaderId,
          cards: deck.cards,
        },
      ],
    }));
  };
  const submit = () => {
    setMessage(null);
    // Closed opponents unmount their inputs, so validate the complete draft as well.
    const parsed = kessenGauntletConfigurationSchema.safeParse({
      ...maps[0],
      ...(maps.length > 1 ? { chapters: maps.slice(1) } : {}),
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      if (!issue) return;
      const chapterIndex =
        issue.path[0] === "chapters" && typeof issue.path[1] === "number"
          ? issue.path[1] + 1
          : 0;
      if (chapterIndex !== selected) selectChapter(chapterIndex);
      const path = issue.path.slice(chapterIndex ? 2 : 0);
      const index = path[0] === "opponents" ? path[1] : undefined;
      const labels: Record<string, string> = {
        id: typeof index === "number" ? "Opponent identity" : "Chapter identity",
        opponents: "Opponents",
        chapters: "Chapters",
        mapImage: "Circuit map background",
        boardImage: "Match background",
        aiId: "Gauntlet AI",
        location: "Location",
        tier: "Difficulty",
        leaderId: "Leader",
        x: "Map X (%)",
        y: "Map Y (%)",
      };
      const field =
        typeof index === "number" ? (path[2] ?? "Opponent") : (path[0] ?? "Chapter");
      const label =
        field === "cards" && typeof path[3] === "number"
          ? `${path[4] === "count" ? "Copies of card" : "Card"} ${path[3] + 1}`
          : (labels[String(field)] ?? String(field));
      setMessage(
        `${typeof index === "number" ? `Opponent ${index + 1}, ` : ""}${label}: ${
          issue.code === "invalid_type" && issue.expected === "number"
            ? "Please enter a valid number."
            : issue.message
        }`,
      );
      if (typeof index === "number") {
        setOpenOpponent(String(index));
        requestAnimationFrame(() => validateNumberInputs(opponentsRef.current));
      }
      return;
    }
    if (!validateNumberInputs(opponentsRef.current)) return;
    save.mutate(
      { revision: data.revision, configuration: parsed.data },
      {
        onSuccess: (result) => {
          actionFeedback.report(result);
          if (!result.success) setMessage(result.message);
        },
        onError: (error) => setMessage(error.message),
      },
    );
  };
  return (
    <>
      {actionFeedback.feedback?.success && !message && (
        <FeedbackAlert feedback={actionFeedback.feedback} />
      )}
      {dialog}
      <ContentBox
        title="Kessen Gauntlet"
        subtitle="Circuit artwork and opponents"
        defaultBackHref="/manual"
      >
        <p className="mb-3">
          Create opponents in{" "}
          <Link href="/manual/ai" className="underline">
            AI Opponents
          </Link>{" "}
          and enable Gauntlet AI, then assign their decks here. Beat Kazehiko to unlock
          the first published chapter. Defeat every opponent in any order to open the
          next. Built-in opponents and Academy lessons keep their progression and
          rewards. Matches use the settings saved when they start.
        </p>
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="min-w-0 max-w-full rounded border bg-background p-2"
              aria-label="Chapter"
              disabled={busy}
              value={selected}
              onChange={(event) => selectChapter(Number(event.target.value))}
            >
              {maps.map((c, i) => (
                <option key={c.id ?? "circuit"} value={i}>
                  {i + 1}. {c.name ?? "Gauntlet"}{" "}
                  {c.published === false ? "(draft)" : ""}
                </option>
              ))}
            </select>
            <Button
              disabled={busy || maps.length >= 50}
              onClick={() => {
                setMaps([
                  ...maps,
                  {
                    ...EMPTY_KESSEN_GAUNTLET,
                    id: nanoid(),
                    name: `Chapter ${maps.length + 1}`,
                    published: false,
                  },
                ]);
                selectChapter(maps.length);
              }}
            >
              Add chapter
            </Button>
            <Button
              variant="outline"
              disabled={busy || !selected}
              onClick={() => moveChapter(selected - 1)}
            >
              Move earlier
            </Button>
            <Button
              variant="outline"
              disabled={busy || selected === maps.length - 1}
              onClick={() => moveChapter(selected + 1)}
            >
              Move later
            </Button>
          </div>
          <label htmlFor="chapter-0">
            Chapter name
            <Input
              id="chapter-0"
              value={draft.name ?? "Gauntlet"}
              disabled={busy}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label htmlFor="chapter-1">
            Description
            <Input
              id="chapter-1"
              value={draft.description ?? ""}
              disabled={busy}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={draft.published ?? true}
              disabled={busy}
              onChange={(e) => setDraft({ ...draft, published: e.target.checked })}
            />{" "}
            Published
          </label>
          <RewardEditor
            label="Chapter completion"
            catalog={catalog}
            value={draft.completion ?? []}
            disabled={busy}
            onChange={(completion) => setDraft({ ...draft, completion })}
          />
          {(["mapImage", "boardImage"] as const).map((field) => (
            <Field
              key={field}
              id={field}
              label={
                field === "mapImage" ? "Circuit map background" : "Match background"
              }
              help="Upload artwork or paste a game media URL. Leave empty to use the default."
            >
              <Input
                id={field}
                value={draft[field]}
                disabled={busy}
                onChange={(event) =>
                  setDraft({ ...draft, [field]: event.target.value })
                }
              />
              <UploadButton
                endpoint="imageUploader"
                disabled={busy}
                onUploadBegin={() => setUploading(true)}
                onClientUploadComplete={(files) => {
                  setUploading(false);
                  const url = readUploadResult(files)?.fileUrl;
                  if (url) setDraft((current) => ({ ...current, [field]: url }));
                }}
                onUploadError={(error) => {
                  setUploading(false);
                  showUploadError(error);
                }}
              />
              <Image
                src={previewImage(
                  draft[field],
                  field === "mapImage" ? KESSEN_IMAGES.circuitMap : KESSEN_IMAGES.board,
                )}
                alt={
                  field === "mapImage"
                    ? "Circuit map preview"
                    : "Match background preview"
                }
                width={600}
                height={300}
                className="max-h-48 w-full rounded-md object-cover"
              />
            </Field>
          ))}
        </div>
      </ContentBox>
      <ContentBox title="Gauntlet opponents" initialBreak>
        {data.ais.length === 0 && (
          <p>Enable Gauntlet AI on an AI opponent to add it here.</p>
        )}
        <div className="grid gap-4" ref={opponentsRef}>
          {draft.opponents.map((opponent, index) => (
            <OpponentEditor
              key={index}
              opponent={opponent}
              index={index}
              ais={data.ais}
              catalog={catalog}
              disabled={busy}
              selected={openOpponent}
              onSelect={setOpenOpponent}
              onChange={(patch) => updateOpponent(index, patch)}
              onRemove={() => {
                setOpenOpponent("");
                setDraft((current) => ({
                  ...current,
                  opponents: current.opponents.filter((_, at) => at !== index),
                }));
              }}
            />
          ))}
        </div>
        <Button
          className="mt-3"
          disabled={
            busy ||
            draft.opponents.length >= 30 ||
            data.ais.every((ai) =>
              draft.opponents.some((opponent) => opponent.aiId === ai.userId),
            )
          }
          onClick={addOpponent}
        >
          <Plus className="mr-2 size-4" />
          Add opponent
        </Button>
        <p className="text-muted-foreground mt-3">
          Gauntlet matches use the usual daily Ryo limits. Repeat drops use the daily
          roll limit. First wins and chapter rewards pay once, even after roster edits.
        </p>
        {message && (
          <p role="alert" className="mt-3">
            {message}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button disabled={busy || !dirty} onClick={submit}>
            <Save className="mr-2 size-4" />
            {save.isPending ? "Saving…" : "Save Gauntlet"}
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              confirmDiscard(() => {
                setReloading(true);
                void onReload().finally(() => setReloading(false));
              })
            }
          >
            {reloading ? "Reloading…" : "Reload configuration"}
          </Button>
        </div>
      </ContentBox>
      <ContentBox title="Map preview" initialBreak>
        <CircuitMap
          circuit={preview}
          cards={catalog.cards}
          packs={catalog.packs}
          mapImage={previewImage(draft.mapImage, KESSEN_IMAGES.circuitMap)}
          onSelect={() => undefined}
        />
      </ContentBox>
    </>
  );
}

function RewardEditor({
  label,
  catalog,
  value,
  onChange,
  disabled,
  pool = false,
}: {
  label: string;
  catalog: KessenCatalog;
  value: GauntletRewards;
  onChange: (v: GauntletRewards) => void;
  disabled: boolean;
  pool?: boolean;
}) {
  const options = [
    ...catalog.cards.filter(
      (c) =>
        c.isCollectible && (!pool || (c.kind !== "LEADER" && c.variant === "STANDARD")),
    ),
    ...(pool ? [] : catalog.packs),
  ]
    .filter((c) => !value.some((item) => item.itemId === c.id))
    .map((c) => ({ value: c.id, label: c.name }));
  return (
    <fieldset className="mb-2 grid min-w-0 gap-2" disabled={disabled}>
      <legend className="font-semibold">{label}</legend>
      {pool && <p>Leave empty to use the deck. Default odds follow difficulty.</p>}
      {value.map(({ itemId, quantity }, index) => (
        <div key={itemId} className="flex items-center gap-2">
          <span className="flex-1">
            {catalog.cards.find((c) => c.id === itemId)?.name ??
              catalog.packs.find((p) => p.id === itemId)?.name ??
              itemId}
          </span>
          {!pool && (
            <NumberInput
              className="w-20"
              aria-label={`${label} quantity`}
              min={1}
              max={99}
              value={quantity}
              onValueChange={(amount) =>
                onChange(
                  value.map((v, i) => (i === index ? { ...v, quantity: amount } : v)),
                )
              }
            />
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => onChange(value.filter((v) => v.itemId !== itemId))}
          >
            Remove
          </Button>
        </div>
      ))}
      <SearchSelect
        label={label}
        options={options}
        value=""
        placeholder={pool ? "Add card" : "Add card or pack"}
        disabled={disabled || value.length >= (pool ? 60 : 10)}
        onChange={(itemId) => onChange([...value, { itemId, quantity: 1 }])}
      />
    </fieldset>
  );
}

function OpponentEditor({
  opponent,
  index,
  ais,
  catalog,
  disabled,
  selected,
  onSelect,
  onChange,
  onRemove,
}: {
  opponent: KessenGauntletOpponent;
  index: number;
  ais: { userId: string; username: string }[];
  catalog: KessenCatalog;
  disabled: boolean;
  selected: string;
  onSelect: Dispatch<SetStateAction<string>>;
  onChange: (patch: Partial<KessenGauntletOpponent>) => void;
  onRemove: () => void;
}) {
  const lookup = catalogById(catalog.cards);
  const validation = validateDeck(
    { leaderId: opponent.leaderId, cards: opponent.cards },
    lookup,
  );
  const leader = lookup[opponent.leaderId];
  const leaders = catalog.cards.filter(
    (card) =>
      card.kind === "LEADER" && card.isCollectible && card.variant === "STANDARD",
  );
  const available = catalog.cards.filter(
    (card) =>
      card.kind !== "LEADER" &&
      card.isCollectible &&
      card.variant === "STANDARD" &&
      (card.faction === "NEUTRAL" || card.faction === leader?.faction),
  );
  const prefix = `opponent-${index}`;
  return (
    <Accordion
      className="@container pb-3"
      title={`Opponent ${index + 1}: ${ais.find((ai) => ai.userId === opponent.aiId)?.username ?? "Choose Gauntlet AI"}`}
      selectionKey={String(index)}
      selectedTitle={selected}
      onClick={onSelect}
      collapsible
      unselectedSubtitle={validation.ok ? "Deck is valid." : "Deck needs attention."}
      selectedSubtitle={validation.ok ? "Deck is valid." : "Deck needs attention."}
    >
      <div className="mb-3 flex justify-end">
        <Button
          variant="destructive"
          size="sm"
          disabled={disabled}
          onClick={onRemove}
          aria-label={`Remove opponent ${index + 1}`}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
      <RewardEditor
        label="First win"
        catalog={catalog}
        disabled={disabled}
        value={opponent.firstWin ?? []}
        onChange={(firstWin) => onChange({ firstWin })}
      />
      <RewardEditor
        label="Every rewarded win"
        catalog={catalog}
        disabled={disabled}
        value={opponent.repeat ?? []}
        onChange={(repeat) => onChange({ repeat })}
      />
      <EnumField
        id={`${prefix}-drops`}
        label="Repeat drops"
        values={["DEFAULT", "NONE", "NOVICE", "ADEPT", "MASTER", "KAGE"] as const}
        value={opponent.dropTable ?? "DEFAULT"}
        disabled={disabled}
        onChange={(table) =>
          onChange({ dropTable: table === "DEFAULT" ? undefined : table })
        }
      />
      {opponent.dropTable === "KAGE" && (
        <p>Kage also rolls for a Forbidden card from the full catalog.</p>
      )}
      {opponent.dropTable !== "NONE" && (
        <RewardEditor
          label="Custom drop pool"
          catalog={catalog}
          disabled={disabled}
          pool
          value={(opponent.dropCardIds ?? []).map((itemId) => ({
            itemId,
            quantity: 1,
          }))}
          onChange={(items) =>
            onChange({ dropCardIds: items.map((item) => item.itemId) })
          }
        />
      )}
      {/* Two fields fit above 432px at the game's root font size. */}
      <div className="grid gap-3 @xl:grid-cols-2">
        <Field id={`${prefix}-ai`} label="Gauntlet AI">
          <SearchSelect
            id={`${prefix}-ai`}
            label="Gauntlet AI"
            value={opponent.aiId}
            options={ais.map((ai) => ({ value: ai.userId, label: ai.username }))}
            placeholder="Choose Gauntlet AI"
            disabled={disabled}
            onChange={(aiId) =>
              onChange({
                aiId,
                ...(!opponent.id
                  ? { legacyId: opponent.legacyId ?? opponent.aiId }
                  : {}),
              })
            }
          />
        </Field>
        <EnumField
          id={`${prefix}-tier`}
          label="Difficulty"
          value={opponent.tier}
          values={KessenTiers}
          disabled={disabled}
          onChange={(tier) => onChange({ tier })}
        />
        <Field id={`${prefix}-location`} label="Location">
          <Input
            id={`${prefix}-location`}
            value={opponent.location}
            disabled={disabled}
            onChange={(event) => onChange({ location: event.target.value })}
          />
        </Field>
        <Field id={`${prefix}-leader`} label="Leader">
          <SearchSelect
            id={`${prefix}-leader`}
            label="Leader"
            value={opponent.leaderId}
            options={leaders.map((card) => ({ value: card.id, label: card.name }))}
            placeholder="Choose leader"
            disabled={disabled}
            onChange={(leaderId) => onChange({ leaderId })}
          />
        </Field>
        {(["x", "y"] as const).map((axis) => (
          <Field
            key={axis}
            id={`${prefix}-${axis}`}
            label={`Map ${axis.toUpperCase()} (%)`}
          >
            <NumberInput
              id={`${prefix}-${axis}`}
              value={opponent[axis]}
              step="any"
              min={KESSEN_CIRCUIT_PIN_BOUNDS[axis].min}
              max={KESSEN_CIRCUIT_PIN_BOUNDS[axis].max}
              disabled={disabled}
              onValueChange={(value) => onChange({ [axis]: value })}
            />
          </Field>
        ))}
      </div>
      <h4 className="mt-3 font-semibold">Deck cards</h4>
      <div className="mt-2 grid gap-2">
        {opponent.cards.map((entry, at) => (
          <div key={at} className="flex min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1">
              <SearchSelect
                label={`Card ${at + 1} for opponent ${index + 1}`}
                value={entry.itemId}
                options={available.map((card) => ({
                  value: card.id,
                  label: card.name,
                }))}
                placeholder={lookup[entry.itemId]?.name ?? entry.itemId}
                disabled={disabled}
                onChange={(itemId) =>
                  onChange({
                    cards: opponent.cards.map((card, row) =>
                      row === at ? { ...card, itemId } : card,
                    ),
                  })
                }
              />
            </div>
            <NumberInput
              aria-label={`Copies of card ${at + 1}`}
              className="w-16 shrink-0"
              value={entry.count}
              min={1}
              max={30}
              disabled={disabled}
              onValueChange={(count) =>
                onChange({
                  cards: opponent.cards.map((card, row) =>
                    row === at ? { ...card, count } : card,
                  ),
                })
              }
            />
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              aria-label={`Remove card ${at + 1}`}
              onClick={() =>
                onChange({ cards: opponent.cards.filter((_, row) => row !== at) })
              }
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
      </div>
      <Button
        className="mt-2"
        variant="outline"
        disabled={disabled || opponent.cards.length >= 60 || !available[0]}
        onClick={() => {
          const card = available.find(
            (entry) => !opponent.cards.some((row) => row.itemId === entry.id),
          );
          if (card)
            onChange({ cards: [...opponent.cards, { itemId: card.id, count: 1 }] });
        }}
      >
        Add card
      </Button>
      <p className="mt-2" role="status">
        {validation.ok
          ? "Deck is valid."
          : validation.errors.map((error) => error.message).join(" ")}
      </p>
    </Accordion>
  );
}

/** Keep incomplete URL edits out of Next Image until they name accepted game media. */
const previewImage = (value: string, fallback: string) =>
  value && kessenGauntletImageSchema.safeParse(value).success ? value : fallback;
