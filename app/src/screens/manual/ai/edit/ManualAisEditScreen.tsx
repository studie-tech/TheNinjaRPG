"use client";

import { MapPin } from "lucide-react";
import { type UseFormReturn, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { NPC_AI_PROFILE_MAX_RULES } from "@/drizzle/constants";
import { useAiEditForm } from "@/hooks/ai";
import { useEditorTitle } from "@/hooks/useEditorTitle";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useRequireRole } from "@/hooks/useRequireRole";
import AiProfileEdit from "@/layout/AiProfileEdit";
import { AiSpriteAnimations } from "@/layout/AiSpriteAnimations";
import { AiTransformationEdit } from "@/layout/AiTransformationEdit";
import ContentBox from "@/layout/ContentBox";
import { AiHelper } from "@/layout/ContentHelp";
import { EditContent } from "@/layout/EditContent";
import { EditorQueryFeedback } from "@/layout/EditorQueryFeedback";
import { EffectTagListEditor } from "@/layout/EffectTagListEditor";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import NindoChange from "@/layout/NindoChange";
import { PoolStatusBars } from "@/layout/PoolStatusBars";
import { SuggestChange } from "@/layout/SuggestChange";
import type { AiWithRelations } from "@/routers/profile";
import { NewContentScreen } from "@/screens/manual/review/NewContentScreen";
import { canChangeContent, isStaffRole } from "@/utils/permissions";
import { type InsertAiSchema, insertAiSchema } from "@/validators/aiInput";
import { WeaknessTag } from "@/validators/combat";

/** Render the manual ai edit screen independently of its route adapter. */
export function ManualAisEditScreen(props: { params: { aiid: string } }) {
  if (props.params.aiid === "new") return <NewContentScreen AiEditor={AiDraft} />;
  return <SavedAiEditor aiId={props.params.aiid} />;
}
function AiDraft({ user }: { user: Parameters<typeof useAiEditForm>[0] }) {
  return <SingleEditUser user={user} canSave={false} refetch={() => undefined} />;
}
function SavedAiEditor({ aiId }: { aiId: string }) {
  const { userData, hasAccess } = useRequireRole(isStaffRole);

  // Keep fetched values intact: nullable enums must stay null for form validation.
  const { data, isPending, isError, isFetching, refetch } = api.profile.getAi.useQuery(
    { userId: aiId },
    { enabled: aiId !== undefined },
  );

  // Prevent unauthorized access
  if (isPending || !userData || !hasAccess) {
    return <Loader explanation="Loading data" />;
  }
  if (!data) {
    return (
      <EditorQueryFeedback
        label="AI"
        subtitle="AI Management"
        backHref="/manual/ai"
        isError={isError}
        isFetching={isFetching}
        onRetry={refetch}
      />
    );
  }

  return (
    <SingleEditUser
      user={data}
      refetch={refetch}
      canSave={canChangeContent(userData.role)}
    />
  );
}

/** Saved AI profiles need the related names for their rule editor. */
type SingleEditUserProps = { refetch: () => void } & (
  | { canSave: boolean; user: AiWithRelations }
  | { canSave: false; user: Parameters<typeof useAiEditForm>[0] }
);

const SingleEditUser: React.FC<SingleEditUserProps> = (props) => {
  const actionFeedback = useMutationFeedback();
  // tRPC utility
  const utils = api.useUtils();

  // Form handling
  const {
    saveFeedback,
    loading,
    effects,
    processedUser,
    form,
    formData,
    setEffects,
    handleUserSubmit,
  } = useAiEditForm(props.user);
  const entryName = useWatch({ control: form.control, name: "username" });
  const heading = useEditorTitle("AI", entryName);

  // Mutations
  const { mutate: updateNindo, isPending: isUpdating } =
    api.profile.updateNindo.useMutation({
      onSuccess: async (data) => {
        actionFeedback.report(data);
        if (data.success) {
          await utils.profile.getNindo.invalidate();
        }
      },
    });

  // Show panel controls
  return (
    <>
      {actionFeedback.feedback && <FeedbackAlert feedback={actionFeedback.feedback} />}
      <ContentBox
        title={heading}
        subtitle="Stats scale by level; editing a stat reweights the level budget"
        defaultBackHref="/manual/ai"
        topRightContent={
          <div className="flex flex-row gap-1">
            {props.canSave && (
              <Button id="ai-placements" hoverText="Overworld Placements" asChild>
                <Link href={`/manual/ai/${processedUser.userId}/placements`}>
                  <MapPin className="h-6 w-6" />
                </Link>
              </Button>
            )}
            <AiHelper
              ai={{
                userId: processedUser.userId,
                username: processedUser.username,
              }}
            />
          </div>
        }
      >
        {!loading && (
          <>
            <PoolStatusBars pools={processedUser} status={processedUser.status} />
            <EditContent
              feedback={saveFeedback}
              guardUnsavedChanges
              schema={insertAiSchema}
              form={form as unknown as UseFormReturn<InsertAiSchema, any>}
              formData={formData}
              showSubmit={props.canSave}
              buttonTxt="Save to Database"
              type="ai"
              relationId={processedUser.userId}
              allowImageUpload={props.canSave}
              onAccept={handleUserSubmit}
            >
              <p className="text-muted-foreground col-span-full text-sm">
                Battlefield footprint reserves a hex-shaped area around the AI. Its full
                footprint must fit when spawning or moving. Attacks can target any
                occupied hex; each effect hits the AI once per cast. Range is measured
                from the footprint edge, while movement range moves its center.
              </p>
              <p className="text-muted-foreground col-span-full text-sm">
                Basic Attack Replacement removes the standard Basic Attack. The selected
                equipped Jutsu uses its normal costs, cooldown, targeting, effects and
                Jutsu animation. When it cannot be used, the AI chooses another legal
                action. Choose None to keep the standard Basic Attack.
              </p>
            </EditContent>
            <div className="mt-2 flex justify-end">
              <SuggestChange
                onSubmitted={
                  props.canSave ? undefined : () => form.reset(form.getValues())
                }
                entityType="AI"
                entityId={processedUser.userId || null}
                getData={() => form.getValues()}
                label={props.canSave ? "Suggest instead" : "Suggest a change"}
              />
            </div>
          </>
        )}
      </ContentBox>

      <EffectTagListEditor
        type="item"
        effects={effects}
        setEffects={setEffects}
        newTag={() =>
          WeaknessTag.parse({ rounds: 100, residualModifier: 0, dmgModifier: 1 })
        }
        tagTitle="AI Tag"
        emptyTitle="AI Tags"
        emptyText="Please add effects to this AI"
      />

      {props.canSave && (
        <>
          <AiProfileEdit
            userData={props.user}
            maxTotalRules={NPC_AI_PROFILE_MAX_RULES}
          />
          <AiSpriteAnimations userId={processedUser.userId} />
          <AiTransformationEdit
            userId={processedUser.userId}
            username={processedUser.username}
          />
          <ContentBox title="Nindo" subtitle="Edit the AI Nindo" initialBreak>
            {isUpdating && <Loader explanation="Updating..." />}
            {!isUpdating && (
              <NindoChange
                userId={processedUser.userId}
                onChange={(data) =>
                  updateNindo({
                    userId: processedUser.userId,
                    content: data.content,
                  })
                }
              />
            )}
          </ContentBox>
        </>
      )}
    </>
  );
};
