"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { BellOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { FederalStatus, UserRank } from "@/drizzle/constants";
import { CONVERSATION_MAX_USERS, MESSAGING_MIN_LEVEL } from "@/drizzle/constants";
import { useConversationCacheUpdate } from "@/hooks/useConversationCacheUpdate";
import { usePlayerDraft } from "@/hooks/usePlayerDraft";
import { AiSenderSelect } from "@/layout/AiSenderSelect";
import { FormErrorSummary } from "@/layout/FormErrorSummary";
import Modal from "@/layout/Modal";
import { PlayerDraftNotice } from "@/layout/PlayerDraftNotice";
import RichInput from "@/layout/RichInput";
import UserSearchSelect from "@/layout/UserSearchSelect";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { canPostAsAi, getMessagingRestriction } from "@/utils/permissions";
import { useUserPicker } from "@/utils/search";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import {
  type CreateConversationSchema,
  createConversationSchema,
} from "@/validators/comments";
import { getSearchValidator } from "@/validators/register";

/**
 * Component for creating a new conversation
 */
export interface NewConversationPromptProps {
  setSelectedConvo?: React.Dispatch<React.SetStateAction<string | null>>;
  preSelectedUser?: {
    userId: string;
    username: string;
    rank: UserRank;
    level: number;
    avatar?: string | null;
    federalStatus: FederalStatus;
  };
  newButton: React.ReactNode;
  /** Renders the restricted state as a circular icon button for narrow rails and toolbars. */
  compact?: boolean;
  /** Open the form right away, e.g. when messaging a player from the chat panel. */
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export const NewConversationPrompt: React.FC<NewConversationPromptProps> = (props) => (
  <NewConversationForm key={props.preSelectedUser?.userId ?? "new"} {...props} />
);

const NewConversationForm: React.FC<NewConversationPromptProps> = (props) => {
  const { data: userData } = useRequiredUserDataSelector((u) => ({
    userId: u.userId,
    role: u.role,
    isBanned: u.isBanned,
    isSilenced: u.isSilenced,
    level: u.level,
  }));
  const { refreshConversationList } = useConversationCacheUpdate();
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(
    props.defaultOpen ?? false,
  );
  const createSubmissionRef = useRef(false);
  const previousCreateDialogOpenRef = useRef(isCreateDialogOpen);

  useEffect(() => {
    if (previousCreateDialogOpenRef.current === isCreateDialogOpen) return;
    previousCreateDialogOpenRef.current = isCreateDialogOpen;
    props.onOpenChange?.(isCreateDialogOpen);
  }, [isCreateDialogOpen, props.onOpenChange]);

  const create = useForm<CreateConversationSchema>({
    resolver: zodResolver(createConversationSchema),
    defaultValues: {
      title: "",
      comment: "",
      users: props.preSelectedUser?.userId ? [props.preSelectedUser?.userId] : [],
      senderId: null,
    },
  });

  const { methods: userSearchMethods, users } = useUserPicker(
    CONVERSATION_MAX_USERS,
    props.preSelectedUser ? [props.preSelectedUser] : [],
  );

  const recipientsDraft = usePlayerDraft({
    form: userSearchMethods,
    ownerId: userData?.userId,
    scope: `new-conversation-receivers:${props.preSelectedUser?.userId ?? "new"}`,
    fields: ["users"],
    // Recovery may retain an intentionally cleared suggestion; submission still requires a receiver.
    validate: (values) =>
      getSearchValidator({ max: CONVERSATION_MAX_USERS })
        .shape.users.element.array()
        .max(CONVERSATION_MAX_USERS)
        .safeParse(values.users).success,
  });
  const draft = usePlayerDraft({
    form: create,
    ownerId: userData?.userId,
    // Receiver edits belong to this composer; opening another player still has its own draft.
    scope: `new-conversation:${props.preSelectedUser?.userId ?? "new"}`,
    fields: ["title", "comment", "users"],
    // The writing receipt coordinates shared clearing; the picker resets only this surface.
    onClear: (hasNewerDraft) =>
      hasNewerDraft
        ? recipientsDraft.resetFields()
        : recipientsDraft.discard({ broadcast: false }),
  });

  // User search for sender selection (AI posting)
  const { methods: senderSearchMethods, user: senderUser } = useUserPicker();
  const canPostAsAI = userData && canPostAsAi(userData.role);
  const composeRestriction = userData ? getMessagingRestriction(userData) : null;

  useEffect(() => {
    // Recovery updates the picker before this render's watched selection catches up.
    const receivers = userSearchMethods.getValues("users").map((u) => u.userId);
    if (JSON.stringify(create.getValues("users")) === JSON.stringify(receivers)) {
      // Validate recovered receivers without publishing unchanged IDs or untouched writing errors.
      void create.trigger("users");
      return;
    }
    create.setValue("users", receivers, { shouldValidate: true });
  }, [users, create, userSearchMethods]);

  const createConversation = api.comments.createConversation.useMutation({
    onMutate: (input) => ({
      draft: draft.prepare(input),
    }),
    onSuccess: async (data, _input, context) => {
      const cleared = data.success && context?.draft && draft.complete(context.draft);
      // Opening the sent conversation acknowledges success; retained writing needs feedback.
      showMutationToast(data, { hideSuccess: !!cleared });
      if (data.success) {
        await refreshConversationList();
        if (!cleared) return;
        setIsCreateDialogOpen(false);
        if (data.conversationId) props.setSelectedConvo?.(data.conversationId);
      }
    },
    onSettled: () => {
      createSubmissionRef.current = false;
    },
  });

  const onSubmit = (event?: React.BaseSyntheticEvent) =>
    create.handleSubmit((data) => {
      // React Query's pending state arrives on the next render. Guard synchronously
      // as well so a rapid click/Enter sequence cannot create two conversations.
      if (createSubmissionRef.current) return;
      createSubmissionRef.current = true;
      createConversation.mutate({
        ...data,
        ...(senderUser?.userId ? { senderId: senderUser.userId } : {}),
      });
    })(event);

  const setCreateDialogOpen: React.Dispatch<React.SetStateAction<boolean>> = (
    value,
  ) => {
    setIsCreateDialogOpen((current) => {
      const next = typeof value === "function" ? value(current) : value;
      const resolved = !next && createSubmissionRef.current ? current : next;
      return resolved;
    });
  };

  return (
    <div className="flex flex-row items-center">
      {userData && composeRestriction && (
        <TooltipProvider delayDuration={50}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                id={props.compact || props.preSelectedUser ? undefined : "conversation"}
                aria-disabled="true"
                onClick={(e) => e.preventDefault()}
                variant="outline"
                size={props.compact ? "icon" : undefined}
                className={cn(
                  "hover:bg-background hover:text-foreground cursor-not-allowed opacity-50",
                  props.compact &&
                    "aspect-square h-[36px] w-auto shrink-0 rounded-full border-dashed p-0",
                )}
                aria-label={`${composeRestriction}. You cannot start a conversation.`}
              >
                <BellOff
                  className={
                    props.compact
                      ? "h-[16px] w-[16px] text-red-500"
                      : "mr-2 h-6 w-6 text-red-500"
                  }
                  aria-hidden
                />
                {!props.compact &&
                  (userData.isBanned
                    ? "Banned"
                    : userData.isSilenced
                      ? "Silenced"
                      : `Level ${MESSAGING_MIN_LEVEL} Required`)}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {composeRestriction}. You cannot start a conversation.
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
      {userData && !composeRestriction && (
        <>
          <button
            type="button"
            id={props.preSelectedUser ? undefined : "conversation"}
            aria-haspopup="dialog"
            aria-expanded={isCreateDialogOpen}
            aria-busy={createConversation.isPending}
            disabled={createConversation.isPending}
            className={`inline-flex items-center border-0 bg-transparent p-0 ${
              createConversation.isPending
                ? "cursor-not-allowed opacity-50"
                : "cursor-pointer"
            }`}
            onClick={(event) => {
              if (createSubmissionRef.current) return;
              event.preventDefault();
              event.stopPropagation();
              setIsCreateDialogOpen(true);
            }}
          >
            {props.newButton}
          </button>
          <Modal
            title="Create a new conversation"
            proceed_label="Submit"
            proceed_loading_label="Creating"
            isOpen={isCreateDialogOpen}
            setIsOpen={setCreateDialogOpen}
            isValid={false}
            isLoading={createConversation.isPending}
            proceedDisabled={!create.formState.isValid || createConversation.isPending}
            onAccept={onSubmit}
          >
            <div aria-busy={createConversation.isPending}>
              <Form {...create}>
                <FormErrorSummary form={create} />
                {canPostAsAI && (
                  <div className="mb-3">
                    <FormLabel>Sender</FormLabel>
                    <AiSenderSelect methods={senderSearchMethods} />
                  </div>
                )}
                <div>
                  <FormLabel>Receivers</FormLabel>
                  <UserSearchSelect
                    useFormMethods={userSearchMethods}
                    label="Users to send to"
                    showAi={false}
                    showYourself={false}
                    maxUsers={CONVERSATION_MAX_USERS}
                  />
                </div>
                <FormField
                  control={create.control}
                  name="title"
                  render={({ field }) => (
                    <FormItem className="mb-2">
                      <FormLabel>Conversation name</FormLabel>
                      <FormControl>
                        <Input placeholder="" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <PlayerDraftNotice
                  draft={{
                    ...draft,
                    available: draft.available && recipientsDraft.available,
                    hasDraft: draft.hasDraft || recipientsDraft.hasDraft,
                  }}
                  disabled={createConversation.isPending}
                />
                <RichInput
                  id="comment"
                  label="Initial conversation message"
                  height="300"
                  placeholder=""
                  control={create.control}
                  error={create.formState.errors.comment?.message}
                />
              </Form>
              {createConversation.data && !createConversation.data.success && (
                <p role="alert" className="mt-3 text-destructive text-sm">
                  {createConversation.data.message}
                </p>
              )}
              {createConversation.isPending && (
                <div
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                  className="mt-3 rounded-md border border-border bg-muted/50 p-2 text-center text-muted-foreground text-sm"
                >
                  Creating
                </div>
              )}
            </div>
          </Modal>
        </>
      )}
    </div>
  );
};
