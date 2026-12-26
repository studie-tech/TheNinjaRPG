"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { FileUser, Info, List } from "lucide-react";
import { useRef } from "react";
import { useForm, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { StaffApplicationTargetRole } from "@/drizzle/constants";
import { StaffApplicationTargetRoles } from "@/drizzle/constants";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import AvatarImage from "@/layout/Avatar";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import Link from "@/layout/Link";
import { cn } from "@/libs/shadui";
import {
  getBanOrSilenceRestriction,
  isStaffRole,
  staffRoleLabel,
} from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";
import type { CreateApplicationSchema } from "@/validators/applications";
import { createApplicationSchema } from "@/validators/applications";
import { StaffGuidelines } from "./StaffGuidelines";
import { StaffPermissions } from "./StaffPermissions";

/** Render the manual staff screen independently of its route adapter. */
export function StaffScreen() {
  const actionFeedback = useMutationFeedback();
  // User Data
  const { data: me } = useUserDataSelector((profile) => ({
    role: profile.role,
    isBanned: profile.isBanned,
    isSilenced: profile.isSilenced,
  }));
  const isStaff = me?.role ? isStaffRole(me.role) : false;
  const applicationRestriction = me ? getBanOrSilenceRestriction(me) : null;

  // Users Query
  const { data } = api.profile.getPublicUsers.useQuery(
    { orderBy: "Staff", isAi: false, limit: 50 },
    {},
  );
  const users = data?.data || [];

  // Applications
  const utils = api.useUtils();
  // Only a player with a character can have applications; a signed-in Clerk session that
  // has not finished registration has no UserData row, so the server would throw NOT_FOUND.
  const { data: myApps } = api.applications.list.useQuery(
    { onlyMine: true },
    { enabled: !!me },
  );
  const pending = myApps?.data?.find((a) => a.state === "PENDING");

  const form = useForm<CreateApplicationSchema>({
    resolver: zodResolver(createApplicationSchema),
    defaultValues: { targetRole: "CONTENT", motivation: "" },
  });
  const targetRole = useWatch({ control: form.control, name: "targetRole" });
  const motivation = useWatch({ control: form.control, name: "motivation" }) ?? "";
  const createApp = api.applications.create.useMutation({
    onSuccess: async (res) => {
      actionFeedback.report(res);
      await utils.applications.list.invalidate();
    },
  });
  const isSubmittingApplication = useRef(false);

  const submitApplication = form.handleSubmit(async (values) => {
    if (isSubmittingApplication.current) return;
    isSubmittingApplication.current = true;
    try {
      await createApp.mutateAsync(values);
    } catch {
      // The shared mutation error handler provides the user-facing feedback.
    } finally {
      isSubmittingApplication.current = false;
    }
  });

  // Render results
  return (
    <>
      {actionFeedback.feedback && <FeedbackAlert feedback={actionFeedback.feedback} />}
      <ContentBox
        title="TNR Staff"
        subtitle="Structure"
        defaultBackHref="/manual"
        topRightContent={
          <div className="flex flex-wrap gap-2">
            {isStaff && (
              <Link href="/manual/logs?view=staff">
                <Button variant="outline">Investigate staff</Button>
              </Link>
            )}
            {pending && (
              <Link href={`/manual/staff/applications/${pending.id}`}>
                <Button>
                  <FileUser className="mr-2 h-5 w-5" />
                  Your Application
                </Button>
              </Link>
            )}
            {isStaff && (
              <Link href={`/manual/staff/applications`}>
                <Button variant={pending ? "default" : "outline"}>
                  <List className="mr-2 h-5 w-5" />
                  Applications
                </Button>
              </Link>
            )}
            {!pending && !applicationRestriction && (
              <Confirm
                title="Apply for Staff"
                proceed_label="Submit Application"
                proceed_loading_label="Submitting"
                button={
                  <Button disabled={createApp.isPending}>
                    <FileUser className="mr-2 h-5 w-5" />
                    Apply
                  </Button>
                }
                isValid={form.formState.isValid}
                isLoading={createApp.isPending}
                keepOpenOnAccept
                confirmDisabled={createApp.isPending}
                disabled={createApp.isPending}
                onAccept={() => void submitApplication()}
              >
                <div
                  className="w-[80vw] max-w-[520px] space-y-3"
                  aria-busy={createApp.isPending}
                >
                  {actionFeedback.feedback && (
                    <FeedbackAlert feedback={actionFeedback.feedback} />
                  )}
                  <div>
                    <div className="mb-1 font-semibold">Target Role</div>
                    <Select
                      onValueChange={(v) =>
                        form.setValue("targetRole", v as StaffApplicationTargetRole, {
                          shouldValidate: true,
                        })
                      }
                      value={targetRole}
                      disabled={createApp.isPending}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select role" />
                      </SelectTrigger>
                      <SelectContent>
                        {StaffApplicationTargetRoles.map((r, i) => (
                          <SelectItem key={`${r}-${i}`} value={r}>
                            {staffRoleLabel(r)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <div className="mb-1 font-semibold">
                      Motivation & Qualifications
                    </div>
                    <Textarea
                      placeholder="Tell us why you want to join the staff..."
                      value={motivation}
                      onChange={(e) =>
                        form.setValue("motivation", e.target.value, {
                          shouldValidate: true,
                        })
                      }
                      rows={6}
                      disabled={createApp.isPending}
                    />
                    <div className="mt-1 flex justify-between text-sm">
                      <span className="text-destructive">
                        {form.formState.errors.motivation?.message}
                      </span>
                      <span
                        className={
                          motivation.length < 10
                            ? "text-muted-foreground"
                            : "text-green-600"
                        }
                      >
                        {motivation.length}/10 min
                      </span>
                    </div>
                  </div>
                </div>
              </Confirm>
            )}
          </div>
        }
      >
        <div className="flex flex-col gap-2">
          <nav
            aria-label="Staff information"
            className="flex flex-wrap gap-x-4 gap-y-2 pb-2"
          >
            <a href="#staff-permissions" className="text-primary underline">
              Role permissions
            </a>
            <a href="#staff-guidelines" className="text-primary underline">
              Guidelines
            </a>
            <a href="#staff-oversight" className="text-primary underline">
              Checks and oversight
            </a>
            <a href="#staff-benefits" className="text-primary underline">
              Benefits
            </a>
            <a href="#staff-concerns" className="text-primary underline">
              Raise a concern
            </a>
          </nav>
          {/* Row 1: Owner, Code Admin, Coders (widths match Moderator, Content, Event below) */}
          <div className="grid grid-cols-3 gap-2 text-center text-black">
            <div className="relative rounded-lg bg-slate-400 p-1 font-bold">
              Owner
              <UserList
                users={users.filter((user) => user.role === "OWNER")}
                expectedLength={1}
                columnCount={2}
              />
              <Information hoverEffect="hover:fill-slate-500">
                Sets the game's direction and long-term goals, oversees the staff teams
                and contributes to technical development.
              </Information>
            </div>
            <div className="relative rounded-lg bg-slate-300 p-1 font-bold">
              Code Admin
              <UserList
                users={users.filter((user) => user.role === "CODING-ADMIN")}
                expectedLength={1}
                columnCount={2}
              />
              <Information hoverEffect="hover:fill-slate-500">
                Leads technical development, coordinates the coding team and works with
                the Owner to prioritize features, review code and deliver fixes.
              </Information>
            </div>
            <div className="rounded-lg bg-pink-300 p-1 font-bold">
              Coders
              <UserList
                users={users.filter((user) => user.role === "CODER")}
                expectedLength={4}
                columnCount={4}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-black">
            {/* Column 1: Moderators */}
            <div className="flex flex-col gap-2">
              <div className="relative rounded-lg bg-red-500 p-1 font-bold">
                Moderator Admin
                <UserList
                  users={users.filter((user) => user.role === "MODERATOR-ADMIN")}
                  expectedLength={1}
                />
                <Information hoverEffect="hover:fill-red-800">
                  Supervises moderation, supports the Head Moderator and reviews
                  escalated issues and rule enforcement.
                </Information>
              </div>
              <div className="rounded-lg bg-emerald-500 p-1 font-bold">
                Head Moderator
                <UserList
                  users={users.filter((user) => user.role === "HEAD_MODERATOR")}
                  expectedLength={1}
                />
              </div>
              <div className="rounded-lg bg-green-800 p-1 font-bold text-white">
                Moderators
                <UserList
                  users={users.filter((user) => user.role === "MODERATOR")}
                  expectedLength={4}
                />
              </div>
              <div className="rounded-lg bg-green-600 p-1 font-bold text-white">
                Junior Moderators
                <UserList
                  users={users.filter((user) => user.role === "JR_MODERATOR")}
                />
              </div>
            </div>

            {/* Column 2: Content */}
            <div className="flex flex-col gap-2">
              <div className="relative rounded-lg bg-purple-500 p-1 font-bold">
                Content Admin
                <UserList
                  users={users.filter((user) => user.role === "CONTENT-ADMIN")}
                  expectedLength={1}
                />
                <Information hoverEffect="hover:fill-purple-700">
                  Oversees content and balance work, coordinates the team and reviews
                  changes to quests, items, jutsu, bloodlines and other game systems.
                </Information>
              </div>
              <div className="rounded-lg bg-sky-600 p-1 font-bold">
                Head Content & Balance
                <UserList
                  users={users.filter((user) =>
                    ["HEAD_CONTENT", "HEAD_BALANCE"].includes(user.role),
                  )}
                  expectedLength={1}
                />
              </div>
              <div className="rounded-lg bg-purple-400 p-1 font-bold">
                Content & Balance
                <UserList
                  users={users.filter((user) =>
                    ["CONTENT", "BALANCE"].includes(user.role),
                  )}
                  expectedLength={6}
                />
              </div>
              <div className="rounded-lg bg-purple-200 p-1 font-bold text-black">
                Junior Content
                <UserList
                  users={users.filter((user) => user.role === "JR_CONTENT")}
                  expectedLength={1}
                />
              </div>
            </div>

            {/* Column 3: Event */}
            <div className="flex flex-col gap-2">
              <div className="relative rounded-lg bg-rose-300 p-1 font-bold">
                Event Admin
                <UserList
                  users={users.filter((user) => user.role === "EVENT-ADMIN")}
                  expectedLength={1}
                />
                <Information hoverEffect="hover:fill-rose-500">
                  Plans and coordinates events, supports event creators and works with
                  the content team to review event content and rewards.
                </Information>
              </div>
              <div className="rounded-lg bg-pink-600 p-1 font-bold">
                Head Event
                <UserList
                  users={users.filter((user) => user.role === "HEAD_EVENT")}
                  expectedLength={1}
                />
              </div>
              <div className="rounded-lg bg-orange-600 p-1 font-bold">
                Event
                <UserList
                  users={users.filter((user) => user.role === "EVENT")}
                  expectedLength={5}
                />
              </div>
              <div className="rounded-lg bg-orange-200 p-1 font-bold text-black">
                Junior Event
                <UserList
                  users={users.filter((user) => user.role === "JR_EVENT")}
                  expectedLength={1}
                />
              </div>
            </div>
          </div>
        </div>
      </ContentBox>
      <StaffPermissions />
      <StaffGuidelines />
    </>
  );
}

interface UserListProps {
  users: {
    userId: string;
    avatar: string | null;
    username: string;
    level: number;
    role: string;
  }[];
  expectedLength?: number;
  columnCount?: number;
}

const UserList: React.FC<UserListProps> = (props) => {
  // Destructure information
  const { users, expectedLength, columnCount = 2 } = props;
  // Show vacant seats if expectedLength is set & there are no users
  if (expectedLength && users.length === 0) {
    return (
      <div
        className={cn(
          expectedLength > 1
            ? `grid grid-cols-1 sm:grid-cols-${columnCount}`
            : "flex flex-row justify-center",
        )}
      >
        {Array.from({ length: expectedLength }, (_, idx) => `staff-vacant-${idx}`).map(
          (key) => (
            <div
              key={key}
              className="m-2 flex aspect-square basis-1/2 items-center justify-center rounded-xl border-2 border-muted-foreground/40 border-dashed font-semibold text-muted-foreground"
            >
              Vacant
            </div>
          ),
        )}
      </div>
    );
  }

  // Show users
  return (
    <div
      className={cn(
        users.length > 1
          ? `grid grid-cols-1 sm:grid-cols-${columnCount}`
          : "flex flex-row justify-center",
      )}
    >
      {users.map((user, i) => (
        <Link
          className="relative basis-1/2 text-center"
          key={`${user.role}-${i}`}
          href={`/username/${user.username}`}
        >
          <AvatarImage
            href={user.avatar}
            alt={user.username}
            hover_effect={true}
            size={100}
          />
          <div>
            <div className="font-bold text-xs">{user.username}</div>
          </div>
        </Link>
      ))}
    </div>
  );
};

interface InformationProps {
  children: React.ReactNode;
  hoverEffect: string;
}

const Information: React.FC<InformationProps> = (props) => {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Info
          className={cn(
            "absolute right-1 bottom-1 h-6 w-6 hover:cursor-pointer",
            props.hoverEffect,
          )}
        />
      </PopoverTrigger>
      <PopoverContent>
        <div className="relative whitespace-normal">{props.children}</div>
      </PopoverContent>
    </Popover>
  );
};
