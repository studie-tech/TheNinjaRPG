"use client";

import { RefreshCw, Search, Unlink } from "lucide-react";
import { useState } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import AvatarImage from "@/layout/Avatar";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Table from "@/layout/Table";
import { DISCORD_LINK_FLAG_PREFIX } from "@/libs/discordLink";
import { canManageDiscordLinks, canViewDiscordLinks } from "@/utils/permissions";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Staff lookup of Discord links, their history and abuse flags. */
export function DiscordLinksStaffScreen() {
  const { data: userData } = useRequiredUserDataSelector((profile) => ({
    role: profile.role,
  }));
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const canView = !!userData && canViewDiscordLinks(userData.role);
  const { data: status } = api.discord.getStatus.useQuery(undefined, {
    enabled: canView,
  });
  const { data, isFetching } = api.discord.searchLinks.useQuery(
    { query },
    { enabled: canView && !!status?.enabled && query.length >= 2 },
  );

  if (!userData) return <Loader explanation="Loading userdata" />;
  if (!canView)
    return (
      <ContentBox
        title="Discord Links"
        subtitle="Staff lookup"
        defaultBackHref="/reports"
      >
        You are not allowed to view Discord links.
      </ContentBox>
    );

  if (!status) return <Loader explanation="Loading" />;
  if (!status.enabled)
    return (
      <ContentBox
        title="Discord Links"
        subtitle="Staff lookup"
        defaultBackHref="/reports"
      >
        Discord linking is disabled.
      </ContentBox>
    );

  return (
    <ContentBox
      title="Discord Links"
      subtitle="Search by character name, Discord id or Discord username"
      defaultBackHref="/reports"
    >
      <form
        className="flex flex-row gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(draft.trim());
        }}
      >
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Username, Discord id or Discord username"
          aria-label="Search Discord links"
        />
        <Button type="submit" className="gap-2" disabled={draft.trim().length < 2}>
          <Search className="h-4 w-4" />
          Search
        </Button>
      </form>
      {isFetching && <Loader explanation="Searching" />}
      {data && !isFetching && (
        <div className="flex flex-col gap-4 pt-4">
          <h3 className="font-bold">Active links ({data.links.length})</h3>
          {data.links.length === 0 && <p className="italic">No active links found.</p>}
          {data.links.map((link) => (
            <DiscordLinkCard
              key={link.userId}
              link={link}
              canManage={canManageDiscordLinks(userData.role)}
            />
          ))}
          <h3 className="font-bold">Link history ({data.history.length})</h3>
          {data.history.length === 0 && <p className="italic">No ended links found.</p>}
          {data.history.length > 0 && (
            <Table
              data={data.history.map((entry) => ({
                id: entry.id,
                character: entry.username ?? entry.userId,
                discord: (
                  <>
                    {entry.discordUsername}
                    <br />
                    <span className="text-muted-foreground text-xs">
                      {entry.discordId}
                    </span>
                  </>
                ),
                linked: new Date(entry.linkedAt).toLocaleDateString(),
                unlinked: new Date(entry.unlinkedAt).toLocaleDateString(),
                reason: `${entry.reason}${entry.cooldownWaived ? " (cooldown waived)" : ""}`,
              }))}
              columns={[
                { key: "character", header: "Character", type: "string" },
                { key: "discord", header: "Discord", type: "jsx" },
                { key: "linked", header: "Linked", type: "string" },
                { key: "unlinked", header: "Unlinked", type: "string" },
                { key: "reason", header: "Reason", type: "string" },
              ]}
            />
          )}
        </div>
      )}
    </ContentBox>
  );
}

const DiscordLinkCard: React.FC<{ link: StaffLink; canManage: boolean }> = ({
  link,
  canManage,
}) => {
  const actionFeedback = useMutationFeedback();
  const utils = api.useUtils();
  const [reason, setReason] = useState("");
  const [waiveCooldown, setWaiveCooldown] = useState(false);
  const onSuccess = async (result: { success: boolean; message: string }) => {
    actionFeedback.report(result);
    if (result.success) await utils.discord.searchLinks.invalidate();
  };
  const { mutate: forceUnlink, isPending: isUnlinking } =
    api.discord.forceUnlink.useMutation({ onSuccess });
  const { mutate: resync, isPending: isResyncing } = api.discord.resync.useMutation({
    onSuccess,
  });
  const flags = link.log.filter((entry) =>
    entry.relatedMsg?.startsWith(DISCORD_LINK_FLAG_PREFIX),
  );

  return (
    <div className="rounded-lg border p-3">
      {actionFeedback.feedback && <FeedbackAlert feedback={actionFeedback.feedback} />}
      <div className="flex flex-row items-center gap-3">
        <div className="w-14 shrink-0">
          <AvatarImage
            href={link.avatar}
            alt={link.username ?? link.userId}
            hover_effect={false}
            size={100}
          />
        </div>
        <div className="grow">
          <Link href={`/userid/${link.userId}`} className="font-bold hover:underline">
            {link.username ?? link.userId}
          </Link>
          {link.sameOwner.length > 0 && (
            <span
              className={`ml-2 rounded px-1.5 py-0.5 text-xs ${link.isPrimary ? "bg-green-600 text-white" : "bg-muted"}`}
            >
              {link.isPrimary ? "Primary" : "Secondary"}
            </span>
          )}
          <p className="text-sm">
            Discord: <span className="font-bold">{link.discordUsername}</span> (
            {link.discordId})
          </p>
          <p className="text-muted-foreground text-xs">
            Discord account created{" "}
            {new Date(link.discordCreatedAt).toLocaleDateString()} · Linked{" "}
            {new Date(link.linkedAt).toLocaleDateString()}
            {link.clerkDiscordId ? ` · Clerk Discord login ${link.clerkDiscordId}` : ""}
          </p>
          {link.sameOwner.map((other) => (
            <p key={other.userId} className="text-sm">
              Same owner (declared via Discord link):{" "}
              <Link
                href={`/userid/${other.userId}`}
                className="font-bold hover:underline"
              >
                {other.username}
              </Link>
            </p>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-1 pt-2 text-sm sm:grid-cols-2">
        <p>
          Last sync:{" "}
          {link.syncedAt ? new Date(link.syncedAt).toLocaleString() : "never"}
          {link.syncedBanned ? " · banned on Discord" : ""}
        </p>
        <p>
          Scopes: {link.scopes.join(", ")}
          {link.tokenSource === "CLERK"
            ? " · token from the Clerk Discord sign-in"
            : ""}
        </p>
        {link.syncError && (
          <p className="text-red-600 sm:col-span-2">Sync error: {link.syncError}</p>
        )}
      </div>
      {flags.length > 0 && (
        <div className="mt-2 rounded border border-amber-500 bg-amber-500/10 p-2 text-sm">
          <p className="font-bold">Flags</p>
          {flags.flatMap((entry) =>
            (entry.changes as string[]).map((change) => (
              <p key={`${entry.id}-${change}`}>{change}</p>
            )),
          )}
        </div>
      )}
      {link.log.length > 0 && (
        <details className="pt-2 text-sm">
          <summary className="cursor-pointer">Activity ({link.log.length})</summary>
          {link.log.map((entry) => (
            <p key={entry.id}>
              {new Date(entry.createdAt).toLocaleString()}: {entry.relatedMsg}
            </p>
          ))}
        </details>
      )}
      {canManage && (
        <div className="flex flex-row flex-wrap gap-2 pt-3">
          <Button
            variant="secondary"
            className="gap-2"
            disabled={isResyncing}
            onClick={() => resync({ userId: link.userId })}
          >
            <RefreshCw className="h-4 w-4" />
            Resync
          </Button>
          <Confirm
            title={`Unlink ${link.discordUsername}`}
            proceed_label={isUnlinking ? null : "Unlink"}
            isLoading={isUnlinking}
            confirmDisabled={reason.trim().length < 3}
            confirmClassName="bg-red-600 text-white hover:bg-red-700"
            button={
              <Button variant="destructive" className="gap-2">
                <Unlink className="h-4 w-4" />
                Force unlink
              </Button>
            }
            onAccept={(e) => {
              e.preventDefault();
              forceUnlink({ userId: link.userId, reason, waiveCooldown });
            }}
          >
            <div className="flex flex-col gap-3">
              <p>
                Removes the link and the Discord roles and nickname it manages. A
                Discord ban stays in place.
              </p>
              <Label htmlFor={`reason-${link.userId}`}>Reason</Label>
              <Input
                id={`reason-${link.userId}`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Why is this link removed?"
              />
              <div className="flex flex-row items-center gap-2">
                <Switch
                  id={`waive-${link.userId}`}
                  checked={waiveCooldown}
                  onCheckedChange={setWaiveCooldown}
                />
                <Label htmlFor={`waive-${link.userId}`}>
                  Waive the unlink cooldown (e.g. to correct a mistaken link)
                </Label>
              </div>
            </div>
          </Confirm>
        </div>
      )}
    </div>
  );
};

type StaffLink = RouterOutputs["discord"]["searchLinks"]["links"][number];
