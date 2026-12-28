"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, Film, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { nanoid } from "nanoid";
import type { RefObject } from "react";
import { useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SPLASH_MAX_VISIBLE } from "@/drizzle/constants";
import { useSplashMutations } from "@/hooks/useSplash";
import ContentBox from "@/layout/ContentBox";
import ContentImageSelector from "@/layout/ContentImageSelector";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import { SuggestChange } from "@/layout/SuggestChange";
import { WelcomeBoard } from "@/layout/WelcomeBoard";
import { WelcomeDialog } from "@/layout/WelcomeDialog";
import type { SplashEntry } from "@/libs/splash";
import {
  isSplashActive,
  matchesSplashSearch,
  splashEditable,
  visibleSplashAnnouncements,
} from "@/libs/splash";
import { parseSplashVideo } from "@/libs/splashVideo";
import { canChangeContent } from "@/utils/permissions";
import { formatDateTimeShort } from "@/utils/time";
import { useRequiredUserData } from "@/utils/UserContext";
import {
  type SplashFormInput,
  type SplashInput,
  splashSchema,
} from "@/validators/splash";

/** Render the manual splash screen independently of its route adapter. */
export function SplashEditorScreen() {
  const { data: user } = useRequiredUserData();
  const allowed = canChangeContent(user?.role ?? "USER");
  const query = api.splash.getForEdit.useQuery(undefined, { enabled: allowed });
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "enabled" | "disabled">("all");
  const [editing, setEditing] = useState<{ entry?: SplashEntry }>();
  const [deleting, setDeleting] = useState<SplashEntry>();
  const [sort, setSort] = useState<"priority" | "created" | "edited">("priority");
  const searchRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string>();
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewToggleRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement>(null);
  const mutations = useSplashMutations({
    onSuccess: (result, createdId) => {
      setMessage(result.success && createdId ? "Announcement created" : result.message);
      if (result.success) {
        setEditing(undefined);
        setDeleting(undefined);
      }
    },
    onError: (error) => setMessage(error.message),
  });
  const pending =
    mutations.create.isPending ||
    mutations.update.isPending ||
    mutations.setEnabled.isPending ||
    mutations.remove.isPending;
  const entries = query.data ?? [];
  const term = search.trim().toLowerCase();
  const filtered = entries.filter(
    (entry) =>
      (filter === "all" || entry.enabled === (filter === "enabled")) &&
      (!term || matchesSplashSearch(entry, term)),
  );
  filtered.sort((a, b) => {
    if (sort === "created") return b.createdAt.getTime() - a.createdAt.getTime();
    if (sort === "edited") return b.updatedAt.getTime() - a.updatedAt.getTime();
    return b.priority - a.priority || b.createdAt.getTime() - a.createdAt.getTime();
  });
  const preview = visibleSplashAnnouncements(entries);
  const visibleIds = new Set(preview.map((entry) => entry.id));
  const liveCount = entries.filter((entry) => isSplashActive(entry)).length;
  if (!allowed) return <p>Only content staff can manage announcements.</p>;
  if (query.isPending) return <Loader explanation="Loading announcements" />;
  if (query.isError)
    return (
      <p role="alert">
        Could not load announcements.{" "}
        <Button onClick={() => void query.refetch()}>Retry</Button>
      </p>
    );
  return (
    <ContentBox
      title="Welcome board"
      subtitle="Manage individual announcements alongside daily rewards"
    >
      <div className="@container space-y-5">
        <div className="bg-popover/50 rounded-lg border p-4">
          <div className="flex flex-col items-start justify-between gap-4 @lg:flex-row">
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="font-semibold">
                {preview.length} of {SPLASH_MAX_VISIBLE} welcome slots filled
              </h2>
              <p className="text-muted-foreground text-sm">
                Live announcements appear in priority order, highest first.
                {liveCount > preview.length &&
                  ` ${liveCount - preview.length} more live entries are outside the limit.`}
              </p>
            </div>
            <Button
              onClick={(event) => {
                returnFocusRef.current = event.currentTarget;
                setMessage(undefined);
                setEditing({});
              }}
            >
              <Plus className="mr-2 h-4 w-4" />
              Create announcement
            </Button>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <div className="flex items-center gap-2">
              <Eye className="text-muted-foreground h-4 w-4" aria-hidden />
              <Label htmlFor="splash-preview">
                Preview splash screen ({preview.length}/{SPLASH_MAX_VISIBLE})
              </Label>
              <Switch
                id="splash-preview"
                ref={previewToggleRef}
                checked={previewOpen}
                onCheckedChange={setPreviewOpen}
              />
            </div>
            <Link
              className="text-sm underline underline-offset-2"
              href="/manual/review"
            >
              Review suggestions
            </Link>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full min-w-0 space-y-1.5 @lg:w-auto @lg:flex-1">
            <Label htmlFor="announcement-search">Search announcements</Label>
            <div className="relative">
              <Search
                className="text-muted-foreground pointer-events-none absolute top-2.5 left-3 h-4 w-4"
                aria-hidden
              />
              <Input
                ref={searchRef}
                id="announcement-search"
                className="pl-9"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Title, text, topic, destination or video"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="block" htmlFor="announcement-filter">
              Status
            </Label>
            <select
              id="announcement-filter"
              className="bg-background border-input h-9 rounded-md border px-2 text-sm"
              value={filter}
              onChange={(event) => setFilter(event.target.value as typeof filter)}
            >
              <option value="all">All entries</option>
              <option value="enabled">Enabled</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label className="block" htmlFor="announcement-sort">
              Sort by
            </Label>
            <select
              id="announcement-sort"
              className="bg-background border-input h-9 rounded-md border px-2 text-sm"
              value={sort}
              onChange={(event) => setSort(event.target.value as typeof sort)}
            >
              <option value="priority">Highest priority</option>
              <option value="created">Newest created</option>
              <option value="edited">Recently edited</option>
            </select>
          </div>
        </div>
        <div className="text-muted-foreground flex flex-wrap justify-between gap-2 text-xs">
          <p role="status">
            Showing {filtered.length} of {entries.length} announcements
          </p>
          <p>All dates in UTC</p>
        </div>
        {message && !editing && !deleting && <p role="status">{message}</p>}
        <div className="space-y-4">
          {filtered.map((entry) => (
            <article
              key={entry.id}
              className={`bg-popover/30 overflow-hidden rounded-lg border ${visibleIds.has(entry.id) ? "border-l-primary border-l-4" : ""}`}
            >
              <div className="flex items-start gap-4 p-4">
                {entry.image && (
                  <Image
                    src={entry.image}
                    alt=""
                    width={64}
                    height={80}
                    className="hidden h-20 w-16 shrink-0 rounded object-cover @lg:block"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold break-words">
                      {entry.name}
                    </h2>
                    <Badge variant={entry.enabled ? "default" : "secondary"}>
                      {entry.enabled
                        ? isSplashActive(entry)
                          ? "Live"
                          : entry.endsAt && entry.endsAt <= new Date()
                            ? "Expired"
                            : "Scheduled"
                        : "Disabled"}
                    </Badge>
                    {entry.videoUrl && (
                      <Badge variant="outline">
                        <Film aria-hidden className="mr-1 size-3.5" />
                        YouTube
                      </Badge>
                    )}
                    {isSplashActive(entry) && !visibleIds.has(entry.id) && (
                      <Badge variant="outline">Outside limit</Badge>
                    )}
                  </div>
                  <p className="line-clamp-2 text-sm leading-relaxed break-words">
                    {entry.description}
                  </p>
                  <p className="text-muted-foreground text-xs break-all">
                    {[entry.topicKey, entry.href, entry.videoUrl]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </div>
              <div className="mx-4 grid grid-cols-2 gap-3 border-t py-3 text-xs">
                <div>
                  <p className="text-muted-foreground mb-1">Created</p>
                  <time dateTime={entry.createdAt.toISOString()}>
                    {formatDateTimeShort(entry.createdAt)}
                  </time>
                </div>
                <div>
                  <p className="text-muted-foreground mb-1">Last edited</p>
                  <time dateTime={entry.updatedAt.toISOString()}>
                    {formatDateTimeShort(entry.updatedAt)}
                  </time>
                </div>
              </div>
              <div className="bg-secondary/40 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                <span className="text-muted-foreground text-xs">
                  Priority <strong className="text-foreground">{entry.priority}</strong>
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={(event) => {
                      returnFocusRef.current = event.currentTarget;
                      setMessage(undefined);
                      setEditing({ entry });
                    }}
                  >
                    <Pencil className="mr-1.5 h-3.5 w-3.5" />
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      setMessage(undefined);
                      mutations.setEnabled.mutate({
                        id: entry.id,
                        enabled: !entry.enabled,
                      });
                    }}
                  >
                    {entry.enabled ? "Disable" : "Enable"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    disabled={pending}
                    onClick={() => {
                      setMessage(undefined);
                      setDeleting(entry);
                    }}
                  >
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                    Delete
                  </Button>
                </div>
              </div>
            </article>
          ))}
          {!filtered.length && (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm">
              <p>
                {entries.length
                  ? "No announcements match these filters."
                  : "Create an announcement to add news to the welcome dialog. Daily rewards remain available."}
              </p>
              {!!entries.length && (
                <Button
                  variant="link"
                  onClick={() => {
                    setSearch("");
                    setFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              )}
            </div>
          )}
        </div>
        <p className="text-muted-foreground text-xs">
          Disable an announcement to keep its topic history. Deleting permanently
          removes the entry and allows its topic to be suggested again.
        </p>
        {deleting && (
          <Modal
            title="Delete announcement?"
            isOpen
            setIsOpen={(open) => {
              if (!open) setDeleting(undefined);
            }}
            tone="destructive"
            proceed_label="Delete announcement"
            proceed_loading_label="Deleting…"
            isLoading={mutations.remove.isPending}
            keepOpenOnAccept
            returnFocusRef={searchRef}
            onAccept={() => {
              setMessage(undefined);
              mutations.remove.mutate({ id: deleting.id });
            }}
          >
            <p>
              Permanently delete <strong>{deleting.name}</strong>? This removes it from
              the welcome board and releases its topic for future suggestions. Disable
              it instead to keep its topic history.
            </p>
            {message && (
              <p role="alert" className="text-destructive mt-3">
                {message}
              </p>
            )}
          </Modal>
        )}
        {previewOpen && (
          <WelcomeDialog
            announcements={preview}
            onClose={() => setPreviewOpen(false)}
            onDismissForToday={() => setPreviewOpen(false)}
            returnFocusRef={previewToggleRef}
          />
        )}
        {editing && (
          <AnnouncementEditor
            key={editing.entry?.id ?? "new"}
            entry={editing.entry}
            pending={pending}
            message={message}
            returnFocusRef={returnFocusRef}
            onClose={() => setEditing(undefined)}
            onSave={(data, id) => {
              setMessage(undefined);
              if (editing.entry)
                mutations.update.mutate({ id: editing.entry.id, data });
              else mutations.create.mutate({ id, data });
            }}
          />
        )}
      </div>
    </ContentBox>
  );
}

function AnnouncementEditor({
  entry,
  pending,
  message,
  returnFocusRef,
  onClose,
  onSave,
}: {
  entry?: SplashEntry;
  pending: boolean;
  message?: string;
  returnFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onSave: (data: SplashInput, id: string) => void;
}) {
  const [imageRelationId] = useState(() => entry?.id ?? nanoid());
  const form = useForm<SplashFormInput, unknown, SplashInput>({
    resolver: zodResolver(splashSchema),
    defaultValues: entry
      ? splashEditable(entry)
      : {
          topicKey: "",
          name: "",
          description: "",
          image: "",
          videoUrl: "",
          href: "/profile",
          linkLabel: "Learn more",
          priority: 0,
          enabled: false,
          startsAt: null,
          endsAt: null,
        },
  });
  const values = useWatch({ control: form.control });
  const preview = splashSchema.safeParse(values);
  const errors = form.formState.errors;
  const video = parseSplashVideo(values.videoUrl?.trim() ?? "");
  return (
    <Modal
      title={entry ? `Edit ${entry.name}` : "Create announcement"}
      isOpen
      setIsOpen={(open) => {
        if (!open) onClose();
      }}
      isLoading={pending}
      returnFocusRef={returnFocusRef}
      className="max-w-3xl"
      bodyClassName="space-y-4 py-2"
      footerExtra={
        <Button type="submit" form="announcement-editor" disabled={pending}>
          {pending ? "Saving…" : "Save announcement"}
        </Button>
      }
    >
      <form
        id="announcement-editor"
        onSubmit={form.handleSubmit((data) => onSave(data, imageRelationId))}
        className="space-y-3"
      >
        <fieldset disabled={pending} className="space-y-3">
          {(
            [
              "name",
              "topicKey",
              "description",
              "videoUrl",
              "image",
              "href",
              "linkLabel",
            ] as const
          ).map((field) => (
            <div key={field}>
              <Label htmlFor={`announcement-${field}`}>
                {
                  {
                    name: "Title",
                    topicKey: "Topic key",
                    description: "Text",
                    videoUrl: "YouTube video (optional)",
                    image: video
                      ? "Video poster (optional, game CDN)"
                      : "Image URL (optional, game CDN)",
                    href: video ? "Game destination (optional)" : "Game destination",
                    linkLabel: "Link text",
                  }[field]
                }
              </Label>
              {field === "videoUrl" ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <Input
                      id="announcement-videoUrl"
                      className="min-w-0"
                      inputMode="url"
                      autoCapitalize="none"
                      placeholder="Paste a YouTube link"
                      aria-describedby="announcement-video-hint"
                      aria-invalid={!!values.videoUrl && !video}
                      {...form.register(field)}
                    />
                    {values.videoUrl && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          form.setValue(field, "", {
                            shouldDirty: true,
                            shouldValidate: true,
                          })
                        }
                      >
                        Remove video
                      </Button>
                    )}
                  </div>
                  <p
                    id="announcement-video-hint"
                    className="text-muted-foreground text-sm"
                    role="status"
                  >
                    {video
                      ? "Plays from the beginning. Clear the game destination to hide the link button."
                      : values.videoUrl && !errors.videoUrl
                        ? "Check the YouTube video link."
                        : "Players choose when to play. Timestamps in shared links are ignored."}
                  </p>
                </div>
              ) : field === "image" ? (
                <Controller
                  control={form.control}
                  name="image"
                  render={({ field: imageField }) => (
                    <div className="space-y-2">
                      <ContentImageSelector
                        label="Announcement image"
                        imageUrl={imageField.value || null}
                        id={imageRelationId}
                        prompt={`${video ? "Landscape video poster" : "Welcome announcement"}: ${values.name ?? ""}. ${values.description ?? ""}`}
                        allowImageUpload
                        emptyImageLabel={
                          video
                            ? "Leave blank to use the YouTube thumbnail"
                            : "Generate or upload announcement artwork"
                        }
                        type="splash"
                        size={video ? "landscape" : "portrait"}
                        maxDim={1024}
                        disabled={pending}
                        onUploadComplete={imageField.onChange}
                      />
                      <Input id="announcement-image" {...imageField} />
                      {imageField.value && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={pending}
                          onClick={() => imageField.onChange("")}
                        >
                          {video ? "Use YouTube thumbnail" : "Remove image"}
                        </Button>
                      )}
                    </div>
                  )}
                />
              ) : field === "description" ? (
                <Textarea
                  id={`announcement-${field}`}
                  {...form.register(field)}
                  maxLength={600}
                />
              ) : (
                <Input
                  id={`announcement-${field}`}
                  {...form.register(field)}
                  disabled={field === "linkLabel" && !values.href}
                  readOnly={field === "topicKey" && !!entry}
                />
              )}
              {field === "topicKey" && (
                <p className="text-muted-foreground text-xs">
                  A stable topic such as tower-defense-release. Disabled topics remain
                  archived.
                </p>
              )}
              {errors[field]?.message && (
                <p role="alert" className="text-destructive text-sm">
                  {errors[field]?.message}
                </p>
              )}
            </div>
          ))}
          <div>
            <Label htmlFor="announcement-priority">
              Priority (higher appears first)
            </Label>
            <Controller
              control={form.control}
              name="priority"
              render={({ field }) => (
                <NumberInput
                  id="announcement-priority"
                  {...field}
                  min={-1000}
                  max={1000}
                  step={1}
                  onValueChange={field.onChange}
                />
              )}
            />
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" {...form.register("enabled")} /> Enabled
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {(["startsAt", "endsAt"] as const).map((field) => (
              <div key={field}>
                <Label htmlFor={`announcement-${field}`}>
                  {field === "startsAt" ? "Start" : "End"} (UTC, optional)
                </Label>
                <Controller
                  control={form.control}
                  name={field}
                  render={({ field: input }) => (
                    <Input
                      id={`announcement-${field}`}
                      type="datetime-local"
                      ref={input.ref}
                      name={input.name}
                      onBlur={input.onBlur}
                      value={input.value?.slice(0, 16) ?? ""}
                      onChange={(event) =>
                        input.onChange(
                          event.target.value ? `${event.target.value}:00.000Z` : null,
                        )
                      }
                    />
                  )}
                />
                {errors[field]?.message && (
                  <p role="alert" className="text-destructive text-sm">
                    {errors[field]?.message}
                  </p>
                )}
              </div>
            ))}
          </div>
          {entry && (
            <SuggestChange
              entityType="SPLASH"
              entityId={entry.id}
              getData={() => {
                const result = splashSchema.safeParse(form.getValues());
                return result.success ? result.data : null;
              }}
            />
          )}
        </fieldset>
      </form>
      {message && <p role="status">{message}</p>}
      {preview.success && (
        <WelcomeBoard
          announcements={[{ ...preview.data, id: entry?.id ?? "preview" }]}
        />
      )}
    </Modal>
  );
}
