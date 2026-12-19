"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle, FileText, Info, Plus, Tag, X } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { api } from "@/app/_trpc/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  SUPPORT_TICKET_CATEGORY_DESCRIPTIONS,
  SUPPORT_TICKET_LIMITS,
  SUPPORT_TICKET_PRIORITY_DESCRIPTIONS,
  SupportTicketCategories,
  type SupportTicketCategory,
  SupportTicketPriorities,
  type SupportTicketPriority,
} from "@/drizzle/constants";
import { useNavigationRouter } from "@/hooks/navigation";
import { usePlayerDraft } from "@/hooks/usePlayerDraft";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import { PlayerDraftNotice } from "@/layout/PlayerDraftNotice";
import RichInput from "@/layout/RichInput";
import { prepareBloodlineReview, reviewTag } from "@/libs/bloodlineReview";
import { getCategoryColor, getPriorityColor } from "@/libs/support";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserInfo } from "@/utils/UserContext";
import { createSupportTicketSchema } from "@/validators/support";

/** Render the support create screen independently of its route adapter. */
export function CreateSupportTicketScreen() {
  const router = useNavigationRouter();
  const { data: userData } = useRequiredUserInfo();
  const [currentTag, setCurrentTag] = useState("");
  const [imageUploading, setImageUploading] = useState(false);

  const ticketForm = useForm<CreateTicketFormDataInput, unknown, CreateTicketFormData>({
    resolver: zodResolver(createSupportTicketSchema),
    defaultValues: {
      title: "",
      description: "",
      priority: "MEDIUM",
      isPublic: false,
      tags: [],
    },
  });
  const draft = usePlayerDraft({
    form: ticketForm,
    ownerId: userData,
    scope: "support:new",
    fields: ["title", "description", "priority", "isPublic", "tags", "category"],
    validate: (values) =>
      (values.category == null ||
        SupportTicketCategories.some((category) => category === values.category)) &&
      (values.tags == null ||
        (Array.isArray(values.tags) &&
          values.tags.every((tag) => typeof tag === "string"))),
  });
  const {
    register,
    handleSubmit,
    formState: { errors },
    setValue,
    control,
  } = ticketForm;

  const watchedCategory = useWatch({ control, name: "category" });
  const watchedPriority = useWatch({ control, name: "priority" });
  const watchedTitle = useWatch({ control, name: "title" });
  const watchedDescription = useWatch({ control, name: "description" });
  const watchedIsPublic = useWatch({ control, name: "isPublic" });
  const watchedTags = useWatch({ control, name: "tags" }) ?? [];
  const review = prepareBloodlineReview(watchedTags, watchedTitle);

  // Create ticket mutation
  const createTicket = api.support.createTicket.useMutation({
    onMutate: (input) => ({ draft: draft.prepare(input) }),
    onSuccess: (data, _input, context) => {
      const cleared = data.success && context?.draft && draft.complete(context.draft);
      // Navigation acknowledges an unchanged submission; retained writing still needs feedback.
      showMutationToast(data, { hideSuccess: !!cleared });
      if (cleared) {
        if (data.data?.ticketId) {
          router.push(`/support/${data.data.ticketId}`);
        } else {
          router.push("/support");
        }
      }
    },
  });

  const onSubmit = (data: CreateTicketFormData) => {
    if (!imageUploading) createTicket.mutate({ ...data });
  };

  const addTag = () => {
    if (
      currentTag.trim() &&
      !watchedTags.includes(currentTag.trim()) &&
      watchedTags.length < SUPPORT_TICKET_LIMITS.MAX_TAGS
    ) {
      const newTags = [...watchedTags, currentTag.trim()];
      setValue("tags", newTags);
      setCurrentTag("");
    }
  };

  const removeTag = (tagToRemove: string) => {
    setValue(
      "tags",
      watchedTags.filter((tag) => tag !== tagToRemove),
    );
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addTag();
    }
  };

  if (!userData) return <Loader explanation="Loading userdata" />;

  return (
    <ContentBox
      title="Create Support Ticket"
      subtitle="Get help with your questions or report issues"
      defaultBackHref="/support"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <PlayerDraftNotice
          draft={draft}
          disabled={createTicket.isPending || imageUploading}
        />
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Basic Information
            </CardTitle>
            <CardDescription>
              Provide a clear title and description of your issue or question.
            </CardDescription>
            <details className="text-sm">
              <summary className="text-primary cursor-pointer font-semibold">
                Request a review after a bloodline change
              </summary>
              <div className="mt-2 space-y-2 rounded-md border bg-popover p-3">
                <p>
                  <b>When to apply</b> · Within 14 days if a change removed a defining
                  ability or forced a new play style. You must have earned or bought the
                  permanent bloodline before the announcement. Small balance adjustments
                  and temporary loans are excluded.
                </p>
                <p>
                  <b>What to include</b> · Name the bloodline, link the dated
                  announcement and describe what you could do before and after. Name a
                  bloodline you already own that you’d like to return to. If you have no
                  alternative, let us know.
                </p>
                <p>
                  Staff may approve one switch and one skill reset per character for
                  this change. Nothing happens automatically.
                </p>
                <Button
                  type="button"
                  disabled={!review || createTicket.isPending}
                  onClick={() => {
                    if (!review) return;
                    setValue("title", review.title, { shouldDirty: true });
                    setValue("tags", review.tags, { shouldDirty: true });
                    setValue("isPublic", review.isPublic, { shouldDirty: true });
                    if (!watchedCategory)
                      setValue("category", "GAMEPLAY_QUESTION", { shouldDirty: true });
                  }}
                >
                  Prepare private request
                </Button>
                {!review ? (
                  <p>Remove a tag to make room for the review tag.</p>
                ) : watchedTags.includes(reviewTag) && !watchedIsPublic ? (
                  <p role="status">
                    Tagged for review. Complete your description and submit below.
                  </p>
                ) : null}
              </div>
            </details>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Title */}
            <div className="space-y-2">
              <Label htmlFor="title">Title *</Label>
              <Input
                id="title"
                {...register("title")}
                placeholder="Brief description of your issue or question"
                className={errors.title ? "border-red-500" : ""}
              />
              {errors.title && (
                <p className="text-red-500 text-sm">{errors.title.message}</p>
              )}
              <p className="text-gray-500 text-xs">
                {watchedTitle?.length || 0} / {SUPPORT_TICKET_LIMITS.TITLE_MAX_LENGTH}{" "}
                characters
              </p>
            </div>

            {/* Description */}
            <div className="space-y-2">
              <RichInput
                id="description"
                control={control}
                label="Description *"
                height="120"
                placeholder="Detailed description of your issue or question. Include steps to reproduce if reporting a bug."
                error={errors.description?.message}
                allowClipboardPaste={true}
                onUploadPendingChange={setImageUploading}
              />
              <div className="flex items-center gap-2 text-muted-foreground text-xs">
                <p>
                  {watchedDescription?.length || 0} /{" "}
                  {SUPPORT_TICKET_LIMITS.DESCRIPTION_MAX_LENGTH} characters
                </p>
                <div>
                  <span className="font-medium">Tip:</span> Copy-pasting is enabled in
                  this field.
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Categorization */}
        <Card>
          <CardHeader>
            <CardTitle>Categorization</CardTitle>
            <CardDescription>
              Help us route your ticket to the right team.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Category */}
            <div className="space-y-2">
              <Label htmlFor="category">Category *</Label>
              <Select
                value={watchedCategory ?? ""}
                onValueChange={(value) =>
                  setValue("category", value as SupportTicketCategory)
                }
              >
                <SelectTrigger className={errors.category ? "border-red-500" : ""}>
                  <SelectValue placeholder="Select a category" />
                </SelectTrigger>
                <SelectContent>
                  {SupportTicketCategories.map((category, i) => (
                    <SelectItem key={`${category}-${i}`} value={category}>
                      <div className="flex items-center gap-2">
                        <Badge className={getCategoryColor(category)}>
                          {category.replaceAll("_", " ")}
                        </Badge>
                        <span className="text-gray-600 text-sm">
                          {SUPPORT_TICKET_CATEGORY_DESCRIPTIONS[category]}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.category && (
                <p className="text-red-500 text-sm">{errors.category.message}</p>
              )}
            </div>

            {/* Priority */}
            <div className="space-y-2">
              <Label htmlFor="priority">Priority</Label>
              <Select
                value={watchedPriority}
                onValueChange={(value) =>
                  setValue("priority", value as SupportTicketPriority)
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select priority" />
                </SelectTrigger>
                <SelectContent>
                  {SupportTicketPriorities.map((priority, i) => (
                    <SelectItem key={`${priority}-${i}`} value={priority}>
                      <div className="flex items-center gap-2">
                        <Badge className={getPriorityColor(priority)}>{priority}</Badge>
                        <span className="text-gray-600 text-sm">
                          {SUPPORT_TICKET_PRIORITY_DESCRIPTIONS[priority]}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Tags */}
            <div className="space-y-2">
              <Label htmlFor="tags">Tags (Optional)</Label>
              <div className="flex gap-2">
                <Input
                  value={currentTag}
                  onChange={(e) => setCurrentTag(e.target.value)}
                  onKeyDown={handleKeyPress}
                  placeholder="Add a tag"
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addTag}
                  disabled={
                    !currentTag.trim() || watchedTags.includes(currentTag.trim())
                  }
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {watchedTags.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {watchedTags.map((tag, i) => (
                    <Badge
                      key={`${tag}-${i}`}
                      variant="secondary"
                      className="flex items-center gap-1"
                    >
                      <Tag className="h-3 w-3" />
                      {tag}
                      <button
                        type="button"
                        onClick={() => removeTag(tag)}
                        className="ml-1 hover:text-red-500"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
              <p className="text-gray-500 text-xs">
                {watchedTags.length} / {SUPPORT_TICKET_LIMITS.MAX_TAGS} tags
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Settings */}
        <Card>
          <CardHeader>
            <CardTitle>Settings</CardTitle>
            <CardDescription>Configure how your ticket is handled.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Public Toggle */}
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Make ticket public</Label>
                <p className="text-gray-500 text-sm">
                  Allow other users to see this ticket
                </p>
              </div>
              <Switch
                checked={watchedIsPublic}
                onCheckedChange={(checked) => setValue("isPublic", checked)}
              />
            </div>

            {watchedIsPublic && (
              <Alert variant="info">
                <Info className="h-4 w-4" />
                <AlertDescription>
                  Public tickets will be visible to all users once resolved and may be
                  used to help other users with similar issues.
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>

        {/* Submit */}
        <div className="flex justify-end gap-4">
          <Button type="submit" disabled={createTicket.isPending || imageUploading}>
            {createTicket.isPending ? (
              <>
                <Loader explanation="" />
                Creating...
              </>
            ) : (
              <>
                <CheckCircle className="mr-2 h-4 w-4" />
                Create Ticket
              </>
            )}
          </Button>
        </div>
      </form>
    </ContentBox>
  );
}

type CreateTicketFormData = z.infer<typeof createSupportTicketSchema>;

type CreateTicketFormDataInput = z.input<typeof createSupportTicketSchema>;
