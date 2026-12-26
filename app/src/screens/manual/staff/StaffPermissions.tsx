"use client";

import { useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { UserRole } from "@/drizzle/constants";
import { REPORT_TIMEOUT_HOURS, UserRoles } from "@/drizzle/constants";
import ContentBox from "@/layout/ContentBox";
import * as permissions from "@/utils/permissions";

/** Explain role permissions using the same role checks as the staff tools. */
export function StaffPermissions() {
  const [role, setRole] = useState<StaffRole>("MODERATOR");
  const roleInfo = staffRoles[role];
  const editableRoles = permissions.canChangeUserRolesTo(role);
  const canChangeRoles = editableRoles.some((availableRole) => availableRole !== role);

  return (
    <ContentBox
      title="Staff Permissions"
      subtitle="Powers and limits by role"
      initialBreak
      id="staff-permissions"
    >
      <div className="space-y-4">
        <p>
          Select a role and expand a category to see its access to in-game staff tools.
          Access does not give permission to use a tool for personal advantage. Actions
          also depend on the account, report state and other checks described below. A
          staff title does not automatically grant access to the database, hosting or
          source code.
        </p>
        <p>
          The profile editor has no fields for combat stats, money or experience.
          Separate tools let the Owner and Code Admin award experience, and let Admins
          award ryo or reputation and adjust Seichi Silver. The categories below show
          the limits for each role.
        </p>
        <div className="space-y-2">
          <label htmlFor="staff-permission-role" className="font-semibold">
            Staff role
          </label>
          <Select value={role} onValueChange={(value) => setRole(value as StaffRole)}>
            <SelectTrigger id="staff-permission-role" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {UserRoles.filter((value) => value !== "USER").map((value) => (
                <SelectItem key={value} value={value}>
                  {staffRoles[value].name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p aria-live="polite">
            <b>{roleInfo.name}:</b> {roleInfo.description}
          </p>
        </div>
        <div className="rounded border p-3">
          <h3 className="font-semibold">Staff appointments</h3>
          <p>
            {canChangeRoles
              ? `Can change roles within this set: ${editableRoles.map(roleName).join(", ")}. Both the current and new role must be in that set.`
              : "Cannot promote or demote other staff through the profile editor."}
          </p>
          <p>
            {permissions.canPromoteUsersToStaff(role)
              ? "Can appoint a regular player directly within that set."
              : "Appointing a regular player to staff requires the staff application process."}
            {permissions.canApproveApplications(role)
              ? " Can record an admin-group decision on staff applications."
              : " Cannot give an admin-group approval on staff applications."}
          </p>
        </div>
        {permissionGroups.map((group) => (
          <details key={group.title} className="rounded border p-3">
            <summary className="min-h-11 cursor-pointer content-center font-semibold">
              {group.title}
            </summary>
            <table className="w-full table-fixed text-left text-sm">
              <caption className="sr-only">
                {roleInfo.name}: {group.title}
              </caption>
              <thead>
                <tr className="border-b">
                  <th scope="col" className="w-2/3 p-2">
                    Tool or information
                  </th>
                  <th scope="col" className="p-2">
                    Access
                  </th>
                </tr>
              </thead>
              <tbody>
                {group.entries.map((entry) => (
                  <tr key={entry.name} className="border-b align-top">
                    <th scope="row" className="p-2 font-normal">
                      {entry.name}
                      {entry.note && (
                        <span className="text-muted-foreground mt-1 block">
                          {entry.note}
                        </span>
                      )}
                    </th>
                    <td className="p-2 font-semibold break-words">
                      {entry.access(role) || "No"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        ))}
        <p className="text-muted-foreground text-sm">
          These are role permissions, not a guarantee that every request will succeed.
          Report status, self-editing limits, required reasons and feature-specific
          checks still apply. The site owner&apos;s account also has identity-specific
          tools for renaming user IDs and removing frozen ryo offers; granting an Owner
          role does not grant those tools.
        </p>
      </div>
    </ContentBox>
  );
}

const roleName = (role: UserRole) =>
  role === "USER" ? "Player" : staffRoles[role].name;

const allowed = (check: (role: UserRole) => boolean) => (role: UserRole) =>
  check(role) ? "Yes" : null;

const profileAccess = (check: (role: UserRole) => boolean) => (role: UserRole) =>
  check(role)
    ? permissions.canOnlyEditSelf(role)
      ? "Own account only"
      : "Other accounts too"
    : null;

const staffRoles = {
  OWNER: {
    name: "Owner",
    description:
      "Sets the game's direction and oversees all teams and technical operations.",
  },
  "CODING-ADMIN": {
    name: "Code Admin",
    description:
      "Leads technical development, reviews code and coordinates fixes and releases.",
  },
  "CONTENT-ADMIN": {
    name: "Content Admin",
    description:
      "Leads content and balance work and reviews changes to game systems and rewards.",
  },
  "EVENT-ADMIN": {
    name: "Event Admin",
    description:
      "Leads event planning and delivery and coordinates with the content team.",
  },
  "MODERATOR-ADMIN": {
    name: "Moderator Admin",
    description:
      "Leads moderation, oversees enforcement and reviews escalated decisions.",
  },
  HEAD_MODERATOR: {
    name: "Head Moderator",
    description:
      "Supports moderators and reviews bans and appeals from moderator decisions.",
  },
  MODERATOR: {
    name: "Moderator",
    description:
      "Handles player reports and applies warnings, silences, trade bans and account bans.",
  },
  JR_MODERATOR: {
    name: "Junior Moderator",
    description:
      "Handles initial reports, warnings and silences; cannot issue account or trade bans.",
  },
  JR_CONTENT: {
    name: "Junior Content",
    description: "Designs content and submits new entries and edits for review.",
  },
  JR_EVENT: {
    name: "Junior Event",
    description: "Designs events and submits new entries and edits for review.",
  },
  HEAD_CONTENT: {
    name: "Head Content",
    description:
      "Coordinates content work and can use account-editing tools on other players.",
  },
  HEAD_BALANCE: {
    name: "Head Balance",
    description:
      "Coordinates balance work and can use account-editing tools on other players.",
  },
  CONTENT: {
    name: "Content",
    description:
      "Builds and maintains game content; profile editing is limited to the member's own account.",
  },
  BALANCE: {
    name: "Balance",
    description:
      "Tests and adjusts game balance; profile editing is limited to the member's own account.",
  },
  HEAD_EVENT: {
    name: "Head Event",
    description:
      "Coordinates event work and can use account-editing tools on other players.",
  },
  EVENT: {
    name: "Event",
    description:
      "Builds and runs events; profile editing is limited to the member's own account.",
  },
  CODER: {
    name: "Coder",
    description:
      "Works on game features and fixes; the in-game role also allows content editing, with profile editing limited to the member's own account.",
  },
} satisfies Record<StaffRole, { name: string; description: string }>;

const permissionGroups: PermissionGroup[] = [
  {
    title: "Accounts and rewards",
    entries: [
      { name: "Change a username", access: profileAccess(permissions.canEditUsername) },
      {
        name: "Change bloodline, bloodline reskin or equipped Sage Mode",
        access: profileAccess(permissions.canEditBloodline),
      },
      { name: "Change village", access: profileAccess(permissions.canEditVillage) },
      { name: "Change rank", access: profileAccess(permissions.canEditRank) },
      {
        name: "Add or remove owned jutsu",
        access: profileAccess(permissions.canEditJutsus),
      },
      {
        name: "Add or remove owned items",
        access: profileAccess(permissions.canEditItems),
      },
      {
        name: "Add or remove badges",
        access: allowed(permissions.canModifyUserBadges),
      },
      {
        name: "Set staff benefits on an account",
        note: "The benefits flag is separate from the account's role and does not grant staff tools.",
        access: allowed(permissions.canEditStaffAccountFlag),
      },
      { name: "Adjust ranked LP", access: allowed(permissions.canEditRankedLp) },
      {
        name: "View and adjust Seichi Silver",
        access: allowed(permissions.canEditSeichiSilver),
      },
      {
        name: "Award experience to one or all players",
        note: "A separate award tool; the profile editor has no combat-stat, experience or money fields.",
        access: allowed((role) => permissions.canAwardExperience({ role })),
      },
      {
        name: "Award reputation points or ryo",
        access: allowed(permissions.canAwardReputation),
      },
      {
        name: "Delete player accounts",
        note: "The deletion waiting period and account-deletion safeguards still apply.",
        access: allowed(permissions.canDeleteUsers),
      },
      {
        name: "Set a companion's permanent potential",
        access: allowed(permissions.canEditPetPotential),
      },
    ],
  },
  {
    title: "Moderation",
    entries: [
      {
        name: "Review player reports",
        note: "Content and Event Admins see initial reports and timeouts. Review rights depend on the report's current state.",
        access: allowed((role) =>
          permissions.canModerateReports(
            { role, userId: "reviewer" },
            { status: "UNVIEWED", reportedUserId: "other-player" },
          ),
        ),
      },
      {
        name: "Issue warnings",
        access: allowed((role) => permissions.canWarnUsers({ role })),
      },
      {
        name: "Issue silences",
        access: allowed((role) => permissions.canSilenceUsers({ role })),
      },
      {
        name: "Issue account or trade bans",
        access: allowed((role) => permissions.canBanUsers({ role })),
      },
      {
        name: `Issue a ${REPORT_TIMEOUT_HOURS}-hour timeout`,
        note: "A timed silence; this tool belongs specifically to Content and Event Admins.",
        access: allowed((role) => permissions.canTimeoutUsers({ role })),
      },
      {
        name: "Review active and escalated account bans",
        note: "Moderators handle initial bans; Head Moderators, Moderator Admins, the Owner and Code Admin handle active bans and escalations.",
        access: allowed(
          (role) =>
            permissions.canModerateReports(
              { role, userId: "reviewer" },
              { status: "BAN_ACTIVATED", reportedUserId: "other-player" },
            ) &&
            permissions.canModerateReports(
              { role, userId: "reviewer" },
              { status: "BAN_ESCALATED", reportedUserId: "other-player" },
            ),
        ),
      },
      {
        name: "Delete other players' comments",
        access: allowed((role) =>
          permissions.canDeleteComment({ role, userId: "reviewer" }, "other-player"),
        ),
      },
      {
        name: "Clear a player's nindo",
        access: allowed((role) => permissions.canClearUserNindo({ role })),
      },
      {
        name: "Inspect Discord account links and abuse flags",
        access: allowed(permissions.canViewDiscordLinks),
      },
      {
        name: "Remove another player's Discord link",
        access: allowed(permissions.canManageDiscordLinks),
      },
    ],
  },
  {
    title: "Content and game systems",
    entries: [
      {
        name: "Create, edit and delete game content",
        note: "Includes items, jutsu, bloodlines, quests and AI opponents. Content changes can affect everyone, even when profile editing is self-only.",
        access: allowed(permissions.canChangeContent),
      },
      {
        name: "Suggest new content",
        access: allowed(permissions.canSuggestNewContent),
      },
      {
        name: "Review and approve content suggestions",
        access: allowed(permissions.canReviewContent),
      },
      { name: "Test hidden quests", access: allowed(permissions.canPlayHiddenQuests) },
      {
        name: "View hidden skill trees and suggest content changes",
        access: allowed(permissions.canAccessHiddenSkillTree),
      },
      {
        name: "Change combat formula settings",
        access: allowed(permissions.canModifyCombatSettings),
      },
      {
        name: "Change event gain settings",
        access: allowed(permissions.canModifyEventGains),
      },
      {
        name: "Manage reward packages and resource silos",
        note: "Reputation rewards require the additional reputation-award permission.",
        access: allowed(permissions.canManageRewards),
      },
      { name: "Manage tournaments", access: allowed(permissions.canManageTournaments) },
      {
        name: "Manage paid store prices and rewards",
        access: allowed(permissions.canManageStore),
      },
      {
        name: "Manage wars and release sectors",
        access: allowed(permissions.canAdministrateWars),
      },
      { name: "Edit clans", access: allowed(permissions.canEditClans) },
      {
        name: "Unequip jutsu or gear for all players",
        access: allowed((role) => permissions.canUnequipAllUsers({ role })),
      },
      {
        name: "Assign starter quests",
        access: allowed(permissions.canEditStarterQuests),
      },
      {
        name: "Remove bloodlines from the roll pool",
        access: allowed(permissions.canRemoveBloodlineFromPool),
      },
    ],
  },
  {
    title: "Information and support",
    entries: [
      {
        name: "See additional profile data and bloodline-roll history",
        note: "Includes earned experience and private PvP records. Does not itself grant IP access.",
        access: allowed(permissions.canSeeSecretData),
      },
      {
        name: "See current and historical IP addresses",
        access: allowed(permissions.canSeeIps),
      },
      {
        name: "See player activity events",
        access: allowed(permissions.canSeeActivityEvents),
      },
      {
        name: "See full battle logs",
        access: allowed(permissions.canViewFullBattleLog),
      },
      {
        name: "Look up other players' battle logs",
        access: allowed(permissions.canViewOtherUsersBattleLogs),
      },
      {
        name: "Handle support tickets, including private tickets and staff-only comments",
        note: "A private ticket is hidden from the public, but is visible to staff across teams.",
        access: allowed(permissions.canAssignSupportTicket),
      },
      {
        name: "Send support issues to GitHub",
        access: allowed(permissions.canEscalateToGithub),
      },
      {
        name: "View recruitment analytics",
        access: allowed(permissions.canViewRecruitmentAnalytics),
      },
      {
        name: "View revenue analytics",
        access: allowed(permissions.canViewRevenueAnalytics),
      },
      {
        name: "View staff review records and summaries",
        access: allowed(permissions.canViewStaffReviews),
      },
    ],
  },
  {
    title: "Other staff tools",
    entries: [
      { name: "Create news posts", access: allowed(permissions.canCreateNews) },
      {
        name: "Publish global notifications",
        access: allowed(permissions.canSubmitNotification),
      },
      { name: "Post as an AI character", access: allowed(permissions.canPostAsAi) },
      {
        name: "Create, edit and close polls",
        access: allowed(permissions.canCreatePolls),
      },
      {
        name: "Manage surveys and read anonymous survey responses",
        access: allowed(permissions.canManageSurveys),
      },
      {
        name: "Enable the global tavern",
        access: allowed(permissions.canEnableGlobalTavern),
      },
      { name: "Moderate reskins", access: allowed(permissions.canModerateReskin) },
      { name: "Use free jutsu reskins", access: allowed(permissions.canReskinFreely) },
      {
        name: "Use staff village swaps and recovery tools",
        access: allowed(permissions.canSwapVillage),
      },
      {
        name: "Reset companion image-generation attempts",
        access: allowed(permissions.canResetPetImageGeneration),
      },
      { name: "Take over a Kage position", access: allowed(permissions.canTakeKage) },
      {
        name: "Clone accounts for debugging",
        access: allowed(permissions.canCloneUser),
      },
      {
        name: "Manage backups and copy them to development",
        access: allowed(permissions.canControlBackups),
      },
      {
        name: "Change the default AI profile",
        access: allowed(permissions.canChangeDefaultAiProfile),
      },
      { name: "Delete referrals", access: allowed(permissions.canDeleteReferral) },
    ],
  },
];

type StaffRole = Exclude<UserRole, "USER">;
type PermissionGroup = {
  title: string;
  entries: { name: string; note?: string; access: (role: UserRole) => string | null }[];
};
