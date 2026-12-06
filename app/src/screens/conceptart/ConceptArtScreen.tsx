"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  BellOff,
  ImageIcon,
  ImageOff,
  ImagePlus,
  Loader2,
  Sparkles,
  Upload,
  User,
  Video,
  X,
} from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { COST_CONCEPT_IMAGE, COST_CONCEPT_VIDEO } from "@/drizzle/constants";
import { useNavigationRouter } from "@/hooks/navigation";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import ConceptImage from "@/layout/ConceptImage";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import { EmptyState } from "@/layout/EmptyState";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import { FormErrorSummary } from "@/layout/FormErrorSummary";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { useInfinitePagination } from "@/libs/pagination";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { getBanOrSilenceRestriction } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";
import { readUploadResult, showUploadError } from "@/utils/uploadResult";
import { UploadDropzone } from "@/utils/uploadthing";
import {
  conceptArtFilterSchema,
  conceptArtPromptSchema,
  conceptVideoPromptSchema,
  type SortOption,
  sortOptions,
  type TimeFrame,
  timeFrame,
} from "@/validators/art";
import type { UserDeltaResponse } from "@/validators/userCache";

/** Render the conceptart screen independently of its route adapter. */
export function ConceptArtScreen() {
  const actionFeedback = useMutationFeedback();
  // State
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);
  const [creationType, setCreationType] = useState<"image" | "video">("image");
  const [deletedImageIds, setDeletedImageIds] = useState<Set<string>>(() => new Set());
  const {
    data: userData,
    updateUser,
    prepareUserUpdate,
  } = useUserDataSelector((u) => ({
    isBanned: u.isBanned,
    isSilenced: u.isSilenced,
    reputationPoints: u.reputationPoints,
  }));

  // Routing
  const router = useNavigationRouter();

  // tRPC Utility
  const utils = api.useUtils();

  // Form handling - filter
  const filterForm = useForm<
    z.input<typeof conceptArtFilterSchema>,
    unknown,
    z.infer<typeof conceptArtFilterSchema>
  >({
    defaultValues: conceptArtFilterSchema.parse({}),
    resolver: zodResolver(conceptArtFilterSchema),
  });

  // Form handling - image prompt
  const promptForm = useForm<
    z.input<typeof conceptArtPromptSchema>,
    unknown,
    z.infer<typeof conceptArtPromptSchema>
  >({
    defaultValues: conceptArtPromptSchema.parse({}),
    resolver: zodResolver(conceptArtPromptSchema),
  });

  // Form handling - video prompt
  const videoPromptForm = useForm<
    z.input<typeof conceptVideoPromptSchema>,
    unknown,
    z.infer<typeof conceptVideoPromptSchema>
  >({
    defaultValues: {
      prompt: "",
      negative_prompt: "",
      seed: Math.floor(Math.random() * 1000000),
      start_image: "",
      last_image: "",
    },
    resolver: zodResolver(conceptVideoPromptSchema),
  });

  // Show a new creation among the viewer's newest art and apply its cost
  const showCreation = async (
    id: string,
    revision: number | undefined,
    delta: UserDeltaResponse["userDelta"],
  ) => {
    filterForm.setValue("only_own", true);
    filterForm.setValue("sort", "Most Recent");
    router.push(`/conceptart/${id}`);
    await Promise.all([
      utils.conceptart.getAll.refetch(),
      updateUser(undefined, { revision, delta }),
    ]);
  };

  // Create a new image
  const { mutate: create, isPending: isImagePending } =
    api.conceptart.create.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (result, _input, revision) => {
        showMutationToast(result, { hideSuccess: true });
        if (result.success && result.imageId) {
          promptForm.setValue("prompt", "");
          await showCreation(result.imageId, revision, result.userDelta);
        }
      },
    });

  // Create a new video
  const { mutate: createVideo, isPending: isVideoPending } =
    api.conceptart.createVideo.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (result, _input, revision) => {
        showMutationToast(
          {
            success: result.success,
            message: result.success
              ? "Video generation started! You'll be redirected to see the progress."
              : result.message,
          },
          { hideSuccess: true },
        );
        if (result.success && result.videoId) {
          videoPromptForm.reset();
          // The video page polls the generation progress
          await showCreation(result.videoId, revision, result.userDelta);
        }
      },
    });

  const isPending = isImagePending || isVideoPending;
  const conceptArtCreateRestriction = userData
    ? getBanOrSilenceRestriction(userData)
    : null;

  // Filters
  const only_own = useWatch({ control: filterForm.control, name: "only_own" });
  const sort = useWatch({ control: filterForm.control, name: "sort" });
  const time_frame = useWatch({
    control: filterForm.control,
    name: "time_frame",
  });

  // Fetch data
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isPending: isListPending,
  } = api.conceptart.getAll.useInfiniteQuery(
    { only_own, sort, time_frame, limit: 50 },
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      placeholderData: (previousData) => previousData,
    },
  );
  const allImage = data?.pages
    .flatMap((page) => page.data)
    .sort((a, b) =>
      sort === "Most Liked"
        ? b.sumReaction - a.sumReaction
        : b.createdAt.getTime() - a.createdAt.getTime(),
    );
  const visibleImages = allImage?.filter((image) => !deletedImageIds.has(image.id));
  useInfinitePagination({ fetchNextPage, hasNextPage, lastElement });

  // Check the viewer can pay for a creation, explaining when they cannot
  const canAfford = (cost: number, message: string) => {
    if (!userData) return false;
    if (userData.reputationPoints >= cost) return true;
    actionFeedback.report({ success: false, message });
    return false;
  };

  // Handle image creation
  const handleCreateImage = (close: () => void) =>
    promptForm.handleSubmit((data) => {
      if (canAfford(COST_CONCEPT_IMAGE, "No reputation points left.") && !isPending) {
        create(data);
        close();
      }
    });

  // Handle video creation
  const handleCreateVideo = (close: () => void) =>
    videoPromptForm.handleSubmit((data) => {
      const message = `Not enough reputation points. Video costs ${COST_CONCEPT_VIDEO} points.`;
      if (canAfford(COST_CONCEPT_VIDEO, message) && !isPending) {
        createVideo(data);
        close();
      }
    });

  // Handle form submit based on creation type
  const handleCreateNew = (close: () => void) => {
    if (creationType === "image") {
      void handleCreateImage(close)();
    } else {
      void handleCreateVideo(close)();
    }
  };

  return (
    <ContentBox
      title="Concept Art"
      subtitle="Create AI art"
      topRightContent={
        <div className="flex flex-row items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-pressed={only_own}
            aria-label="Show only my art"
            hoverText="Show only my art"
            onClick={() => filterForm.setValue("only_own", !only_own)}
          >
            <User
              aria-hidden
              className={cn("h-6 w-6", only_own && "text-orange-500")}
            />
          </Button>
          <Select
            onValueChange={(e) => filterForm.setValue("sort", e as SortOption)}
            defaultValue={sort}
            value={sort}
          >
            <SelectTrigger>
              <SelectValue placeholder={`None`} />
            </SelectTrigger>
            <SelectContent>
              {sortOptions.map((value, i) => (
                <SelectItem key={`${value}-${i}`} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            onValueChange={(e) => filterForm.setValue("time_frame", e as TimeFrame)}
            defaultValue={time_frame}
            value={time_frame}
          >
            <SelectTrigger>
              <SelectValue placeholder={`None`} />
            </SelectTrigger>
            <SelectContent>
              {timeFrame.map((value, i) => (
                <SelectItem key={`${value}-${i}`} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {userData && conceptArtCreateRestriction && (
            <TooltipProvider delayDuration={50}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      id="new-art"
                      disabled
                      variant="outline"
                      aria-label={`${conceptArtCreateRestriction}. You cannot create concept art.`}
                    >
                      <BellOff className="mr-2 h-6 w-6 text-red-500" />
                      {userData.isBanned ? "Banned" : "Silenced"}
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  {conceptArtCreateRestriction}. You cannot create concept art.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
          {userData && !conceptArtCreateRestriction && (
            <Confirm
              title="Create New"
              button={
                <Button id="new-art">
                  {isPending ? (
                    <Loader2 className="mr-2 h-6 w-6 animate-spin" />
                  ) : (
                    <Sparkles className="mr-2 h-6 w-6" />
                  )}
                  New
                </Button>
              }
              disabled={isPending}
              proceed_label={`Create ${creationType === "image" ? "Image" : "Video"}`}
              keepOpenOnAccept
              onClose={actionFeedback.clear}
              onAccept={(_, { close }) => handleCreateNew(close)}
            >
              <div className="flex flex-col gap-1">
                {actionFeedback.feedback && (
                  <FeedbackAlert feedback={actionFeedback.feedback} />
                )}
                <p className="pb-3 italic">
                  You currently have{" "}
                  <b>{userData.reputationPoints} reputation points</b>.<br /> Creating
                  concept art costs reputation points to help cover the cost of running
                  AI models.
                </p>
                <Tabs
                  value={creationType}
                  onValueChange={(v) => setCreationType(v as "image" | "video")}
                  className="w-full"
                >
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="image" className="flex items-center gap-2">
                      <ImageIcon className="h-4 w-4" />
                      Image ({COST_CONCEPT_IMAGE} rep)
                    </TabsTrigger>
                    <TabsTrigger value="video" className="flex items-center gap-2">
                      <Video className="h-4 w-4" />
                      Video ({COST_CONCEPT_VIDEO} reps)
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="image" className="mt-4">
                    <ImageCreationForm form={promptForm} />
                  </TabsContent>
                  <TabsContent value="video" className="mt-4">
                    <VideoCreationForm form={videoPromptForm} />
                  </TabsContent>
                </Tabs>
                <p className="pt-3 text-muted-foreground text-xs">
                  By creating concept art, you agree that it may be used for
                  advertisement purposes by TheNinja-RPG.
                </p>
              </div>
            </Confirm>
          )}
        </div>
      }
    >
      <h2 className="mb-2 text-lg font-semibold">Community artwork</h2>
      {isListPending && <Loader explanation="Loading concept art" />}
      {visibleImages?.length === 0 && (
        <EmptyState
          icon={ImageOff}
          title={only_own ? "You have not created any art here yet" : "No art here yet"}
          description={[
            time_frame === "All Time"
              ? "Nothing has been posted yet."
              : "Nothing was posted in the selected period.",
            userData && !conceptArtCreateRestriction
              ? "Press New to create your own."
              : null,
          ]
            .filter(Boolean)
            .join(" ")}
          action={
            <>
              {time_frame !== "All Time" && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => filterForm.setValue("time_frame", "All Time")}
                >
                  Show all time
                </Button>
              )}
              {only_own && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => filterForm.setValue("only_own", false)}
                >
                  Show everyone&apos;s art
                </Button>
              )}
            </>
          }
        />
      )}
      <div className="relative grid w-full grow grid-cols-2 sm:grid-cols-3 md:grid-cols-4">
        {visibleImages?.map((image, i) => {
          return (
            <div
              key={image.id}
              ref={i === visibleImages.length - 1 ? setLastElement : null}
              className="p-2 text-white"
            >
              <Link href={`/conceptart/${image.id}`} aria-label={`Image ${image.id}`}>
                <ConceptImage
                  image={image}
                  onDeleted={(imageId) =>
                    setDeletedImageIds((current) => {
                      const next = new Set(current);
                      next.add(imageId);
                      return next;
                    })
                  }
                />
              </Link>
            </div>
          );
        })}
      </div>
    </ContentBox>
  );
}

/** Form component for creating images */
const ImageCreationForm: React.FC<{
  form: ReturnType<
    typeof useForm<
      z.input<typeof conceptArtPromptSchema>,
      unknown,
      z.infer<typeof conceptArtPromptSchema>
    >
  >;
}> = ({ form }) => (
  <Form {...form}>
    <FormErrorSummary form={form} />
    <div className="space-y-4">
      <FormField
        control={form.control}
        name="prompt"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Prompt</FormLabel>
            <FormControl>
              <Input
                placeholder="Describe your image..."
                {...field}
                value={field.value as string}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="seed"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Seed value</FormLabel>
            <FormControl>
              <NumberInput
                optional
                placeholder="Seed value"
                value={(field.value as number) ?? ""}
                onOptionalValueChange={field.onChange}
                onBlur={field.onBlur}
                name={field.name}
                ref={field.ref}
              />
            </FormControl>
            <FormDescription>Use the same seed to get similar results</FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  </Form>
);

/** Form component for creating videos */
const VideoCreationForm: React.FC<{
  form: ReturnType<
    typeof useForm<
      z.input<typeof conceptVideoPromptSchema>,
      unknown,
      z.infer<typeof conceptVideoPromptSchema>
    >
  >;
}> = ({ form }) => (
  <Form {...form}>
    <FormErrorSummary form={form} />
    <div className="space-y-4">
      <FormField
        control={form.control}
        name="prompt"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Prompt</FormLabel>
            <FormControl>
              <Textarea
                placeholder="Describe your video scene..."
                className="min-h-[80px]"
                {...field}
                value={field.value as string}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="negative_prompt"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Negative Prompt (optional)</FormLabel>
            <FormControl>
              <Input
                placeholder="What to avoid in the video..."
                {...field}
                value={field.value as string}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="seed"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Seed value</FormLabel>
            <FormControl>
              <NumberInput
                optional
                placeholder="Seed value"
                value={(field.value as number) ?? ""}
                onOptionalValueChange={field.onChange}
                onBlur={field.onBlur}
                name={field.name}
                ref={field.ref}
              />
            </FormControl>
            <FormDescription>Use the same seed to get similar results</FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
      <div className="grid grid-cols-2 gap-4">
        <FormField
          control={form.control}
          name="start_image"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Start Image (optional)</FormLabel>
              <FormControl>
                <ConceptArtImageSelector
                  value={field.value as string | undefined}
                  onChange={field.onChange}
                  label="First frame"
                />
              </FormControl>
              <FormDescription>First frame (max 256KB)</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="last_image"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Last Image (optional)</FormLabel>
              <FormControl>
                <ConceptArtImageSelector
                  value={field.value as string | undefined}
                  onChange={field.onChange}
                  label="Final frame"
                />
              </FormControl>
              <FormDescription>Final frame (max 256KB)</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>
    </div>
  </Form>
);

/** Reusable component for selecting concept art images (upload or from gallery) */
const ConceptArtImageSelector: React.FC<{
  value?: string;
  onChange: (url: string) => void;
  label: string;
}> = ({ value, onChange, label }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"upload" | "gallery">("upload");

  // Fetch user's own concept art images (only images, not videos)
  const { data: userImages, isLoading } = api.conceptart.getAll.useQuery(
    { only_own: true, sort: "Most Recent", time_frame: "All Time", limit: 50 },
    { enabled: isOpen && activeTab === "gallery" },
  );

  const imageOnlyArt =
    userImages?.data.filter((img) => img.mediaType === "image") ?? [];

  const handleSelectImage = (imageUrl: string) => {
    onChange(imageUrl);
    setIsOpen(false);
  };

  if (value) {
    return (
      <div className="flex justify-center">
        <div className="relative">
          <Image
            src={value}
            alt={`${label} preview`}
            width={120}
            height={200}
            className="rounded-md object-cover"
          />
          <button
            type="button"
            onClick={() => onChange("")}
            className="absolute top-1 right-1 rounded-full bg-red-500 p-1 text-white hover:bg-red-600"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-24 w-full border-dashed">
          <div className="flex flex-col items-center gap-2 text-muted-foreground">
            <ImagePlus className="h-8 w-8" />
            <span className="text-xs">Select {label}</span>
          </div>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Select {label}</DialogTitle>
        </DialogHeader>
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as "upload" | "gallery")}
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="upload" className="flex items-center gap-2">
              <Upload className="h-4 w-4" />
              Upload
            </TabsTrigger>
            <TabsTrigger value="gallery" className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4" />
              My Gallery
            </TabsTrigger>
          </TabsList>
          <TabsContent value="upload" className="mt-4">
            <UploadDropzone
              endpoint="conceptArtFrameUploader"
              onClientUploadComplete={(res) => {
                const url = readUploadResult(res)?.fileUrl;
                if (url) {
                  onChange(url);
                  setIsOpen(false);
                }
              }}
              onUploadError={showUploadError}
              className="ut-button:bg-primary ut-allowed-content:text-xs ut-label:text-sm"
            />
          </TabsContent>
          <TabsContent value="gallery" className="mt-4">
            {isLoading ? (
              <div className="flex items-center justify-center p-8">
                <Loader2 className="h-8 w-8 animate-spin" />
              </div>
            ) : imageOnlyArt.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground">
                <p>No concept art images found.</p>
                <p className="text-sm">Create some images first!</p>
              </div>
            ) : (
              <div className="h-[300px] overflow-y-auto">
                <div className="grid grid-cols-3 gap-2 p-1">
                  {imageOnlyArt.map((img) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => img.image && handleSelectImage(img.image)}
                      className="relative aspect-square overflow-hidden rounded-md transition-all hover:ring-2 hover:ring-primary"
                    >
                      {img.image && (
                        <Image
                          src={img.image}
                          alt={img.prompt.slice(0, 50)}
                          fill
                          className="object-cover"
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};
