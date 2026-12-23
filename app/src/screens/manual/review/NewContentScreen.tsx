"use client";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { type ComponentType, Suspense } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { ContentProposalEntityTypes, ItemTypes } from "@/drizzle/constants";
import { useRequireRole } from "@/hooks/useRequireRole";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { ENTITY_LABELS, REJECT_REASON_LABELS } from "@/libs/contentReview/labels";
import { canSuggestNewContent } from "@/utils/permissions";

/** A draft uses the ordinary entity form without any write-capable controls. */
export function NewContentScreen({ AiEditor }: { AiEditor?: AiDraftEditor }) {
  return (
    <Suspense fallback={<Loader explanation="Loading editor" />}>
      <ContentDraft AiEditor={AiEditor} />
    </Suspense>
  );
}

type AiDraftEditor = ComponentType<{ user: Extract<Draft, { type: "AI" }>["row"] }>;
function ContentDraft({ AiEditor }: { AiEditor?: AiDraftEditor }) {
  const params = useSearchParams();
  const { hasAccess } = useRequireRole(canSuggestNewContent);
  const type = AiEditor
    ? "AI"
    : ContentProposalEntityTypes.find(
        (value) => value !== "AI" && value === params.get("type"),
      );
  const rejectedId = params.get("rejectedId") ?? undefined;
  const itemType = ItemTypes.find((value) => value === params.get("itemType"));
  const { data, isPending } = api.contentReview.getDraft.useQuery(
    { entityType: type ?? "JUTSU", itemType, rejectedId },
    {
      enabled: hasAccess && !!type,
      staleTime: rejectedId ? 0 : Infinity,
      refetchOnWindowFocus: false,
    },
  );
  if (!type || (!isPending && !data))
    return (
      <p role="alert">
        This editor is unavailable. <Link href="/manual">Return to manual</Link>
      </p>
    );
  if (!data || !hasAccess) return <Loader explanation="Loading editor" />;
  return (
    <>
      <p className="mb-3 rounded border p-3 text-sm">
        <strong>
          {rejectedId ? "Revise" : "Suggest New"} {ENTITY_LABELS[type]}
        </strong>{" "}
        · This draft stays in your browser until you submit it for review. Leaving this
        page discards unsent edits.
      </p>
      {"reason" in data && (
        <p className="mb-3 text-sm">
          Reviewer feedback · {data.reason && REJECT_REASON_LABELS[data.reason]}{" "}
          {data.feedback}
        </p>
      )}
      <DraftEditor
        key={rejectedId ?? type + itemType}
        draft={data}
        AiEditor={AiEditor}
      />
    </>
  );
}
type Draft = NonNullable<RouterOutputs["contentReview"]["getDraft"]>;

function DraftEditor({ draft, AiEditor }: { draft: Draft; AiEditor?: AiDraftEditor }) {
  const props = { canSave: false as const, refetch: async () => undefined };
  switch (draft.type) {
    case "SPLASH":
      return <Splash data={draft.row} entityId={draft.entityId} />;
    case "JUTSU":
      return <Jutsu {...props} jutsu={draft.row} />;
    case "ITEM":
      return <Item {...props} item={draft.row} />;
    case "BLOODLINE":
      return <Bloodline {...props} bloodline={draft.row} />;
    case "QUEST":
      return <Quest {...props} quest={draft.row} />;
    case "BADGE":
      return <Badge {...props} badge={draft.row} />;
    case "AI":
      return AiEditor ? <AiEditor user={draft.row} /> : null;
    case "TITLE":
      return <Title canSave={false} title={draft.row} />;
    case "GAME_ASSET":
      return <Asset {...props} asset={draft.row} />;
  }
}
const Splash = dynamic(() =>
  import("../splash/SplashEditorScreen").then((m) => m.ReviseAnnouncement),
);
const Jutsu = dynamic(() =>
  import("../jutsu/edit/JutsuEditScreen").then((m) => m.SingleEditJutsu),
);
const Item = dynamic(() =>
  import("../item/edit/ItemEditScreen").then((m) => m.SingleEditItem),
);
const Bloodline = dynamic(() =>
  import("../bloodline/edit/BloodlineEditScreen").then((m) => m.SingleEditBloodline),
);
const Quest = dynamic(() =>
  import("../quest/edit/ManualQuestEditScreen").then((m) => m.SingleEditQuest),
);
const Badge = dynamic(() =>
  import("../badge/edit/BadgeEditScreen").then((m) => m.SingleEditBadge),
);
const Title = dynamic(() =>
  import("../title/edit/TitleEditScreen").then((m) => m.SingleTitleEdit),
);
const Asset = dynamic(() =>
  import("../asset/edit/AssetEditScreen").then((m) => m.SingleEditAsset),
);
