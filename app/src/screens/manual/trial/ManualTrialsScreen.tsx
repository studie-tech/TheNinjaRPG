"use client";

import { Crown, FilePlus, Pencil, Trash2 } from "lucide-react";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useNavigationRouter } from "@/hooks/navigation";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { showMutationToast } from "@/libs/toast";
import { canChangeContent } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";

/** Staff management list for Trials under /manual/trial. */
export function ManualTrialsScreen() {
  const router = useNavigationRouter();
  const utils = api.useUtils();
  const { data: userData } = useUserDataSelector((u) => ({ role: u.role }));
  const canEdit = canChangeContent(userData?.role ?? "USER");

  const { data: trials, isPending } = api.trial.listAll.useQuery(undefined, {
    enabled: canEdit,
  });

  const { mutate: createTrial, isPending: isCreating } = api.trial.create.useMutation({
    onSuccess: async (data) => {
      if (data.success) {
        showMutationToast({ success: true, message: "Trial created" });
        await utils.trial.listAll.invalidate();
        router.push(`/manual/trial/edit/${data.message}`);
      } else {
        showMutationToast(data);
      }
    },
  });

  const { mutate: deleteTrial, isPending: isDeleting } = api.trial.delete.useMutation({
    onSuccess: async (data) => {
      showMutationToast(data);
      if (data.success) {
        await Promise.all([
          utils.trial.listAll.invalidate(),
          utils.trial.getActive.invalidate(),
          utils.trial.getHistory.invalidate(),
        ]);
      }
    },
  });

  if (!canEdit) {
    return (
      <ContentBox title="Trials" subtitle="Content Editor" defaultBackHref="/manual">
        <p className="text-muted-foreground text-sm">
          You do not have permission to manage Trials.
        </p>
      </ContentBox>
    );
  }

  return (
    <ContentBox
      title="Trials"
      subtitle="Manage PvE Trial gauntlets, boss scaling, and rewards"
      defaultBackHref="/manual"
      topRightContent={
        <Button type="button" disabled={isCreating} onClick={() => createTrial()}>
          <FilePlus className="mr-1.5 h-4 w-4" aria-hidden />
          {isCreating ? "Creating..." : "New Trial"}
        </Button>
      }
    >
      {isPending ? (
        <Loader explanation="Loading Trials" />
      ) : !trials?.length ? (
        <p className="text-muted-foreground text-sm">
          No Trials have been created yet. Click &ldquo;New Trial&rdquo; to create one.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {trials.map((entry) => (
            <div
              key={entry.id}
              className="bg-card flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center"
            >
              <Image
                src={entry.image}
                alt={entry.name}
                width={64}
                height={64}
                className="h-16 w-16 shrink-0 rounded-lg object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold">{entry.name}</h3>
                  <Badge
                    variant={
                      entry.status === "ACTIVE"
                        ? "default"
                        : entry.status === "HISTORY"
                          ? "secondary"
                          : "outline"
                    }
                  >
                    {entry.status}
                  </Badge>
                  <span className="text-muted-foreground text-xs">
                    Rev {entry.revision}
                  </span>
                </div>
                <p className="text-muted-foreground mt-0.5 line-clamp-2 text-xs">
                  {entry.description}
                </p>
                <div className="text-muted-foreground mt-1 flex flex-wrap gap-3 text-xs">
                  <span>
                    {entry.bossDetails.length - 1} sub-bosses + 1{" "}
                    <Crown className="inline h-3 w-3 text-amber-500" aria-hidden />{" "}
                    final boss
                  </span>
                  <span>Stats: +{entry.statScalingPercent}% per level</span>
                  <span>Tags: +{entry.tagScalingPercent}% per level</span>
                  {entry.startsAt && (
                    <span>Starts: {new Date(entry.startsAt).toLocaleDateString()}</span>
                  )}
                  {entry.endsAt && (
                    <span>Ends: {new Date(entry.endsAt).toLocaleDateString()}</span>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link href={`/manual/trial/edit/${entry.id}`}>
                    <Pencil className="mr-1 h-4 w-4" aria-hidden />
                    Edit
                  </Link>
                </Button>
                <Confirm
                  title="Delete Trial"
                  proceed_label="Delete"
                  tone="destructive"
                  triggerLabel={`Delete ${entry.name}`}
                  button={
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={isDeleting}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  }
                  onAccept={() => deleteTrial({ id: entry.id })}
                >
                  Are you sure you want to delete <b>{entry.name}</b>? This cannot be
                  undone.
                </Confirm>
              </div>
            </div>
          ))}
        </div>
      )}
    </ContentBox>
  );
}
