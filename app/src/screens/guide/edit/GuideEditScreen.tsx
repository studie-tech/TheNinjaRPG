"use client";

import { Plus, Trash2 } from "lucide-react";
import type { UseFormReturn } from "react-hook-form";
import { useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { GuideArticle } from "@/drizzle/schema";
import { useGuideEditForm } from "@/hooks/guide";
import { useNavigationRouter } from "@/hooks/navigation";
import { useEditorTitle } from "@/hooks/useEditorTitle";
import { useRequireRole } from "@/hooks/useRequireRole";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import { EditContent } from "@/layout/EditContent";
import { EditorQueryFeedback } from "@/layout/EditorQueryFeedback";
import { GuideFaq } from "@/layout/GuideArticleView";
import Loader from "@/layout/Loader";
import { PublishingReview } from "@/layout/PublishingReview";
import { prepareGuideHtml } from "@/libs/guide/html";
import { showMutationToast } from "@/libs/toast";
import { parseHtml } from "@/utils/parse";
import { canChangeContent } from "@/utils/permissions";
import { GuideArticleValidator, type ZodGuideArticleType } from "@/validators/guide";

/** Render the guide edit screen independently of its route adapter. */
export function GuideEditScreen(props: { params: { id: string } }) {
  const params = props.params;
  const guideId = params.id;
  const { userData, hasAccess } = useRequireRole(canChangeContent);

  const { data, isPending, isError, isFetching, refetch } = api.guide.get.useQuery(
    { id: guideId },
    { enabled: !!guideId && !!userData },
  );

  if (isPending || !userData || !hasAccess) {
    return <Loader explanation="Loading data" />;
  }
  if (!data) {
    return (
      <EditorQueryFeedback
        label="guide"
        subtitle="Guide Management"
        backHref="/guide"
        isError={isError}
        isFetching={isFetching}
        onRetry={refetch}
      />
    );
  }

  return <SingleEditGuide article={data} refetch={refetch} />;
}

const SingleEditGuide: React.FC<{
  article: GuideArticle;
  refetch: () => void;
}> = ({ article, refetch }) => {
  const router = useNavigationRouter();
  const {
    saveFeedback,
    form,
    formData,
    handleGuideSubmit,
    isPending: isSaving,
  } = useGuideEditForm(article, refetch);
  const values = useWatch({ control: form.control });
  const catalog = api.guide.getAll.useQuery({ includeDrafts: true });
  const content = useWatch({ control: form.control, name: "content" }) ?? "";
  const faq = useWatch({ control: form.control, name: "faq" }) ?? [];
  const title = useWatch({ control: form.control, name: "title" }) ?? article.title;
  const heading = useEditorTitle("guide", title);

  const { mutate: remove, isPending } = api.guide.delete.useMutation({
    onSuccess: (data) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success) {
        router.push("/guide");
      }
    },
  });

  return (
    <ContentBox
      title={heading}
      subtitle="Guide Management"
      defaultBackHref="/guide"
      topRightContent={
        <Confirm
          title="Delete Guide"
          button={
            <Button variant="destructive" size="sm" disabled={isPending}>
              <Trash2 className="mr-1 h-4 w-4" />
              Delete
            </Button>
          }
          onAccept={() => remove({ id: article.id })}
        >
          <p>Delete this guide article? This cannot be undone.</p>
        </Confirm>
      }
    >
      <Tabs defaultValue="edit">
        <TabsList>
          <TabsTrigger value="edit">Edit</TabsTrigger>
          <TabsTrigger value="preview">Preview</TabsTrigger>
        </TabsList>
        <TabsContent value="edit" className="mt-4">
          <div className="mb-4">
            <PublishingReview
              kind="guide"
              title={title}
              content={content}
              guide={{
                slug: values.slug ?? "",
                category: values.category ?? article.category,
                image: values.image ?? null,
                excerpt: values.excerpt ?? null,
                seoTitle: values.seoTitle ?? null,
                seoDescription: values.seoDescription ?? null,
              }}
              relatedArticles={(catalog.data ?? [])
                .filter((entry) => entry.id !== article.id)
                .map((entry) => ({
                  title: entry.title,
                  href: `/guide/edit/${entry.id}`,
                }))}
              relatedScope="the guide catalog"
              relatedError={catalog.isError}
              onRetryRelated={() => void catalog.refetch()}
            />
          </div>
          <EditContent
            feedback={saveFeedback}
            schema={GuideArticleValidator}
            form={form as unknown as UseFormReturn<ZodGuideArticleType>}
            formData={formData}
            showSubmit={true}
            buttonTxt={values.published ? "Save published guide" : "Save draft"}
            submitDisabled={isSaving}
            submitLoading={isSaving}
            type="guide"
            relationId={article.id}
            allowImageUpload={true}
            onAccept={handleGuideSubmit}
          />
          <p className="text-muted-foreground mt-3 text-sm">
            Published reference tables refresh from game data. Each reference heading
            controls the first table before the next heading. Move them together; give
            custom tables a separate heading. This preview shows saved snapshots.
          </p>
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-bold">FAQ</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={faq.length >= 12 || isSaving}
                onClick={() =>
                  form.setValue("faq", [...faq, { question: "", answer: "" }], {
                    shouldDirty: true,
                  })
                }
              >
                <Plus className="mr-1 h-4 w-4" />
                Add question ({faq.length}/12)
              </Button>
            </div>
            {faq.map((item, index) => (
              <div key={`faq-${index}`} className="grid gap-2 rounded-md border p-3">
                <Input
                  value={item.question}
                  aria-label={`FAQ question ${index + 1}`}
                  maxLength={200}
                  aria-invalid={!!form.formState.errors.faq?.[index]?.question}
                  placeholder="Question"
                  onChange={(event) => {
                    const next = [...faq];
                    next[index] = { ...item, question: event.target.value };
                    form.setValue("faq", next, { shouldDirty: true });
                  }}
                />
                {form.formState.errors.faq?.[index]?.question?.message && (
                  <p role="alert" className="text-destructive text-sm">
                    {form.formState.errors.faq[index].question.message}
                  </p>
                )}
                <Textarea
                  value={item.answer}
                  aria-label={`FAQ answer ${index + 1}`}
                  maxLength={1000}
                  aria-invalid={!!form.formState.errors.faq?.[index]?.answer}
                  placeholder="Answer"
                  rows={3}
                  onChange={(event) => {
                    const next = [...faq];
                    next[index] = { ...item, answer: event.target.value };
                    form.setValue("faq", next, { shouldDirty: true });
                  }}
                />
                {form.formState.errors.faq?.[index]?.answer?.message && (
                  <p role="alert" className="text-destructive text-sm">
                    {form.formState.errors.faq[index].answer.message}
                  </p>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    form.setValue(
                      "faq",
                      faq.filter((_, faqIndex) => faqIndex !== index),
                      { shouldDirty: true },
                    )
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
        </TabsContent>
        <TabsContent value="preview" className="mt-4">
          <article className="space-y-3 [&_a]:font-bold [&_a]:text-orange-500 [&_h2]:mt-5 [&_h2]:font-bold [&_h2]:text-xl [&_h3]:mt-4 [&_h3]:font-semibold [&_ul]:ml-5 [&_ul]:list-disc">
            {parseHtml(prepareGuideHtml(content).html)}
          </article>
          <GuideFaq
            faq={faq.filter((entry) => entry.question.trim() && entry.answer.trim())}
          />
        </TabsContent>
      </Tabs>
    </ContentBox>
  );
};
