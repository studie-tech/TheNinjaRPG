import ContentBox from "@/layout/ContentBox";
import Link from "@/layout/Link";

/** Public conduct, oversight and reporting guidance for players and staff. */
export function StaffGuidelines() {
  return (
    <>
      <ContentBox
        title="Staff Guidelines"
        subtitle="Fair play and accountability"
        initialBreak
        id="staff-guidelines"
      >
        <div className="space-y-4">
          <p>
            Staff help build, maintain and moderate TheNinja-RPG. Players should be able
            to understand what staff can do, what limits apply and where to raise a
            concern. Staff are subject to the game rules and must use their access for
            their assigned work.
          </p>
          <section>
            <h3 className="font-semibold">Fair treatment and conflicts of interest</h3>
            <p>
              Staff must not use tools, unreleased information or moderation powers to
              benefit themselves, friends, clans or villages. Personal relationships and
              in-game rivalries must not determine rewards, balance changes or
              enforcement. When a personal connection could affect a decision, raise it
              with the relevant team lead and ask another staff member to handle the
              decision or review.
            </p>
          </section>
          <section>
            <h3 className="font-semibold">Content changes and testing</h3>
            <p>
              Content and balance work is discussed within the team and overseen by
              content leadership. Staff are expected to explain changes and obtain the
              relevant team approval. This is a working policy: the editor does not
              require a second person to approve every save.
            </p>
            <p className="mt-2">
              Test accounts and access to unreleased content support development and bug
              reproduction. Invited players may help test when their experience is
              useful. Testing access must not be used to pass advance answers, rewards
              or other advantages to selected players. Staff may keep a separate player
              account; that account is still subject to the same fair-play expectations.
            </p>
          </section>
          <section id="balance-change-notices">
            <h3 className="font-semibold">Publishing gameplay and balance changes</h3>
            <p>
              Changes to damage, effects, costs, cooldowns, targeting, prerequisites,
              rewards, acquisition or a build’s identity need a player-facing
              explanation. Jutsu, item and bloodline edits record a public reason with
              their content history. Explain why the change is needed and which players
              or builds are affected. Cosmetic corrections should be labeled clearly.
            </p>
            <p className="mt-2">
              Content leadership should announce a regular balance window in News. Group
              routine tuning into that window and avoid disruptive changes during active
              wars. A serious bug, exploit or urgent fairness issue can justify an
              emergency change: identify it as an emergency, explain the reason and
              record when it took effect. Editor saves apply immediately; an announced
              future time does not schedule a save.
            </p>
            <p className="mt-2">
              Before release, check both the current reference data and explanatory
              guide text. Publish a concise{" "}
              <Link href="/news" className="underline">
                News
              </Link>{" "}
              digest with the effective UTC time, the reason and player impact, links to
              each affected reference/history and relevant guide, and any follow-up.
              Returning players should be able to catch up from this digest. Announce
              consequential changes before applying them when possible, and urgent fixes
              promptly after release. Protect private cases and unreleased content in
              public notes.
            </p>
          </section>
          <section>
            <h3 className="font-semibold">Disagreements and staff conduct</h3>
            <p>
              Raise disagreements with the relevant Head or Admin, who can coordinate
              across teams. Escalate unresolved issues, or concerns involving that lead,
              to another relevant Admin or the Owner. Keep personal information and case
              evidence in the appropriate review channels. Confidentiality must not be
              used to prevent a concern from reaching another reviewer. Staff should
              address questions respectfully and explain the applicable rule or process
              without publicly exposing another player&apos;s case.
            </p>
          </section>
          <section>
            <h3 className="font-semibold">Joining staff</h3>
            <p>
              Use the Apply button on this page to describe the role you want and how
              you can contribute. Community participation, reliability and relevant
              skills help staff assess applications. The application process requires
              approval from all four admin groups: Coding, Content, Event and
              Moderation. The Owner&apos;s approval counts toward the Coding group. The
              Code Admin also has a limited direct-appointment tool; it is not a general
              permission held by every Admin.
            </p>
          </section>
        </div>
      </ContentBox>
      <ContentBox
        title="Checks and Oversight"
        subtitle="What is recorded and who reviews it"
        initialBreak
        id="staff-oversight"
      >
        <div className="space-y-4">
          <section>
            <h3 className="font-semibold">Permissions are checked by the server</h3>
            <p>
              Each tool checks the acting account&apos;s permissions. Content, Balance,
              Event and Coder roles are limited to their own account in the profile
              editor. Head roles and Admins have broader access where their specific
              permissions allow it. A benefits flag does not grant staff permissions,
              and playing with the regular-player view does not remove staff-tool access
              from an account that still has a staff role.
            </p>
          </section>
          <section>
            <h3 className="font-semibold">Changes leave reviewable records</h3>
            <p>
              Profile edits require a written reason and record the actor, target, time
              and changes in the action log. An automated check assesses whether the
              reason is clear; it does not decide whether a change is fair or replace
              human review. Experience awards and Seichi Silver adjustments also produce
              action-log entries. Reputation and ryo awards have a separate rewards
              record. Moderation decisions are recorded in the associated report with
              decision comments.
            </p>
            <p className="mt-2">
              Staff can review actions across teams, rather than relying only on the
              person who made a change. Players can inspect the{" "}
              <Link href="/manual/logs" className="text-primary underline">
                Content Log
              </Link>
              . You can also inspect{" "}
              <Link href="/manual/awards" className="text-primary underline">
                reputation and ryo awards
              </Link>
              . Some views anonymize staff names or restrict information. A public log
              is a useful starting point for a question, not a complete record of every
              staff activity or the context behind a decision.
            </p>
          </section>
          <section>
            <h3 className="font-semibold">Appeals go to another reviewer</h3>
            <p>
              Head Moderators review appeals from Moderator decisions. The Moderator
              Admin handles escalations and appeals from Head Moderator decisions. If
              that Admin made the original decision, another senior moderator or
              administrator should handle the appeal. Staff must not resolve a report
              against themselves; the report tools enforce this restriction.
            </p>
            <p className="mt-2">
              The in-game escalation option is available for an active account ban that
              has not been marked admin-resolved. Other concerns, or cases with no
              escalation option, can be raised through a support ticket and directed to
              a different reviewer. Reviewer separation is a staff procedure; the tools
              do not automatically assign every appeal to a different person.
            </p>
          </section>
          <section>
            <h3 className="font-semibold">Privacy and unreleased content</h3>
            <p>
              Staff do not publicly discuss another player&apos;s ban evidence or
              private case details. IP addresses have a narrower permission than general
              staff access. Private support tickets are visible to staff across teams,
              so they are not a confidential channel to only one administrator. Staff
              should explain processes and outcomes where possible while protecting
              personal information, investigations and unreleased event or quest
              details.
            </p>
          </section>
        </div>
      </ContentBox>
      <ContentBox
        title="Staff Benefits"
        subtitle="Recognition for staff contributions"
        initialBreak
        id="staff-benefits"
      >
        <div className="space-y-3">
          <p>
            Staff work is voluntary. Benefits recognize that contribution and are
            separate from permission to edit accounts or moderate players. A staff
            member may have benefits on a designated player account without making that
            account hold a staff role with editing powers.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Diamond Federal Support, free bloodline reskins and free jutsu swaps.
            </li>
            <li>
              For each year of service, the relevant Admin may approve a random S-rank
              roll from S-ranks the member does not own, based on actual work and
              contribution.
            </li>
            <li>
              Content, event and coding contributions may earn Seichi Silver under the
              staff work-reward arrangements. This is recognition for completed work,
              not permission to award currency to oneself or friends.
            </li>
          </ul>
          <p>Warnings, silences and bans must not be used to earn staff rewards.</p>
        </div>
      </ContentBox>
      <ContentBox
        title="Raise a Concern"
        subtitle="Questions, appeals and suspected misuse"
        initialBreak
        id="staff-concerns"
      >
        <div className="space-y-3">
          <p>
            Questions about fairness are welcome. You do not need to prove a case before
            asking for a review. Give enough detail to help someone check what happened,
            and separate what you observed from what you suspect.
          </p>
          <p>
            You can inspect changes yourself in the{" "}
            <Link href="/manual/logs" className="text-primary underline">
              Content Log
            </Link>
            . Filter by the type of content and search the recorded changes, then
            include relevant entries when raising a concern.
          </p>
          <p>
            Anyone can audit the{" "}
            <Link
              href="https://github.com/studie-tech/TheNinjaRPG"
              className="text-primary underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              public codebase
            </Link>
            , including the{" "}
            <Link
              href="https://github.com/studie-tech/TheNinjaRPG/blob/main/app/src/server/api/routers/logs.ts"
              className="text-primary underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              log access code
            </Link>{" "}
            and{" "}
            <Link
              href="https://github.com/studie-tech/TheNinjaRPG/blob/main/app/src/utils/permissions.ts"
              className="text-primary underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              staff permission checks
            </Link>
            . You can verify how changes are recorded and that in-game staff roles
            provide no general tool to rewrite or selectively delete content-log
            entries. Account deletion removes logs authored by the deleted account, and
            owner-only account-ID maintenance updates attribution, so these records are
            not an immutable ledger. Database and code access are separate from in-game
            staff permissions.
          </p>
          <ol className="list-decimal space-y-2 pl-5">
            <li>
              For a moderation decision, open the relevant{" "}
              <Link href="/reports" className="text-primary underline">
                report
              </Link>{" "}
              and use its escalation option when available.
            </li>
            <li>
              For account changes, rewards, favoritism or other staff conduct,
              <Link href="/support/create" className="text-primary underline">
                {" "}
                create a support ticket
              </Link>
              . Include usernames, approximate dates, the affected content and any
              report, log or message links. Keep personal evidence out of public chat.
            </li>
            <li>
              Name the team or staff member involved and request review by someone
              uninvolved. If the concern involves a team lead, direct it to another
              Admin or the Owner. A private ticket keeps the issue out of public view,
              but does not hide it from the staff member being discussed.
            </li>
          </ol>
          <p>
            A review should explain the relevant rule, the evidence that can be shared
            and whether a correction is needed. A logged action can be legitimate or
            mistaken; reviewing the context is how we distinguish them.
          </p>
        </div>
      </ContentBox>
    </>
  );
}
