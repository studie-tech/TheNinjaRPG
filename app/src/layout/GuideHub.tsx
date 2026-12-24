"use client";

import { FilePlus, Pencil, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  GUIDE_CATEGORY_LABELS,
  GUIDE_HUB_CATEGORY_ORDER,
  IMG_MANUAL_COMBAT,
} from "@/drizzle/constants";
import { useNavigationRouter } from "@/hooks/navigation";
import ContentBox from "@/layout/ContentBox";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import NavTabs from "@/layout/NavTabs";
import { PageArt } from "@/layout/PageArt";
import { showMutationToast } from "@/libs/toast";
import type { GuideSummary } from "@/queries/guide";
import { groupBy } from "@/utils/grouping";
import { canChangeContent, getContentRole } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";

interface GuideHubProps {
  articles: GuideSummary[];
}

const ALL_TAB = "All";
const GUIDE_TABS = [
  ALL_TAB,
  ...GUIDE_HUB_CATEGORY_ORDER.map((key) => GUIDE_CATEGORY_LABELS[key]),
];
const HUB_TITLE = "TheNinja-RPG Guide";
const HUB_SUBTITLE = "How to play the ninja browser game in Seichi";

export const GuideHub: React.FC<GuideHubProps> = ({ articles }) => {
  const { data: role } = useUserDataSelector(getContentRole);
  const router = useNavigationRouter();
  const isStaff = Boolean(role && canChangeContent(role));
  const [category, setCategory] = useState<string>(ALL_TAB);
  const [search, setSearch] = useState("");

  const { mutate: create, isPending } = api.guide.create.useMutation({
    onSuccess: (data) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success) {
        router.push(`/guide/edit/${data.message}`);
      }
    },
  });

  const { data: staffArticles } = api.guide.getAll.useQuery(
    { includeDrafts: true },
    { enabled: isStaff },
  );
  // The drafts a disabled read left in the cache stay out of the player view.
  const catalog = (isStaff && staffArticles) || articles;
  const featured = catalog.find((article) => article.slug === "getting-started");
  const selectedCategory = GUIDE_HUB_CATEGORY_ORDER.find(
    (key) => GUIDE_CATEGORY_LABELS[key] === category,
  );

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return catalog.filter((article) => {
      if (selectedCategory && article.category !== selectedCategory) return false;
      if (!query) return true;
      return (
        article.title.toLowerCase().includes(query) ||
        (article.excerpt ?? "").toLowerCase().includes(query) ||
        article.slug.includes(query)
      );
    });
  }, [catalog, search, selectedCategory]);

  const grouped = useMemo(() => {
    const groups = groupBy(visible, "category");
    return GUIDE_HUB_CATEGORY_ORDER.filter((key) => groups.has(key)).map((key) => ({
      key,
      label: GUIDE_CATEGORY_LABELS[key],
      articles: groups.get(key) ?? [],
    }));
  }, [visible]);

  return (
    <>
      <ContentBox
        title={HUB_TITLE}
        subtitle={HUB_SUBTITLE}
        topRightContent={
          isStaff ? (
            <Button id="create-guide" disabled={isPending} onClick={() => create()}>
              <FilePlus className="mr-2 h-5 w-5" />
              New
            </Button>
          ) : undefined
        }
      >
        <GuideHubIntro />
        <div className="mt-4 flex flex-col gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search the guide"
              className="pl-8"
              aria-label="Search the guide"
            />
          </div>
          <NavTabs
            id="guide-category"
            listClassName="flex-wrap justify-center"
            current={category}
            options={GUIDE_TABS}
            onChange={setCategory}
          />
        </div>
        {featured && (
          <Link
            href={`/guide/${featured.slug}`}
            className="group mt-4 flex items-center gap-3 rounded-lg border p-3 transition-colors hover:border-orange-500 hover:bg-orange-500/5"
          >
            <PageArt>
              <Image
                src={featured.image || IMG_MANUAL_COMBAT}
                alt={featured.title}
                width={320}
                height={160}
                className="h-[88px] w-36 shrink-0 rounded-md border object-cover"
              />
            </PageArt>
            <div className="min-w-0">
              <p className="font-bold text-xs uppercase tracking-wide text-muted-foreground">
                Start here
              </p>
              <p className="mt-1 font-bold leading-tight group-hover:text-orange-600">
                {featured.title}
              </p>
              <p className="mt-1 line-clamp-2 text-sm">
                {featured.excerpt ??
                  "Start here if you are new to TheNinja-RPG and the world of Seichi."}
              </p>
            </div>
          </Link>
        )}
      </ContentBox>

      {grouped.map((group) => (
        <ContentBox
          key={group.key}
          title={group.label}
          subtitle={`${group.articles.length} article${group.articles.length === 1 ? "" : "s"}`}
          initialBreak={true}
          alreadyHasH1={true}
          id={group.key}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {group.articles.map((article) => (
              <GuideCard key={article.id} article={article} isStaff={isStaff} />
            ))}
          </div>
        </ContentBox>
      ))}

      {visible.length === 0 && (
        <ContentBox title="No matching guides" initialBreak={true} alreadyHasH1={true}>
          <p>Try another category or search term.</p>
        </ContentBox>
      )}
    </>
  );
};

/**
 * Keep the guide header and filters in place while the catalog loads. Filters stay
 * disabled until their results are available; article placeholders reserve space below.
 */
export const GuideHubSkeleton: React.FC = () => (
  <>
    <ContentBox title={HUB_TITLE} subtitle={HUB_SUBTITLE}>
      <GuideHubIntro />
      <fieldset disabled className="mt-4 flex min-w-0 flex-col gap-3 opacity-50">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search the guide"
            className="pl-8"
            aria-label="Search the guide"
          />
        </div>
        <NavTabs
          listClassName="flex-wrap justify-center"
          current={ALL_TAB}
          options={GUIDE_TABS}
        />
      </fieldset>
      <div className="mt-4 flex items-center gap-3 rounded-lg border p-3">
        <PageArt>
          <Skeleton className="h-[88px] w-36 shrink-0" />
        </PageArt>
        <div className="flex min-w-0 grow flex-col gap-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-full" />
        </div>
      </div>
    </ContentBox>
    {GUIDE_HUB_CATEGORY_ORDER.slice(0, 2).map((key) => (
      <ContentBox
        key={key}
        title={GUIDE_CATEGORY_LABELS[key]}
        subtitle={<Skeleton className="w-16">&nbsp;</Skeleton>}
        initialBreak={true}
        alreadyHasH1={true}
      >
        <div
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          role="status"
          aria-label="Loading guides"
        >
          {GUIDE_CARD_SKELETONS.map((card) => (
            <div
              key={card}
              className="flex gap-3 rounded-lg border p-3"
              aria-hidden="true"
            >
              <PageArt>
                <Skeleton className="h-20 w-32 shrink-0" />
              </PageArt>
              <div className="flex min-w-0 grow flex-col gap-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-5/6" />
              </div>
            </div>
          ))}
        </div>
      </ContentBox>
    ))}
  </>
);

const GuideHubIntro: React.FC = () => (
  <p>
    Official first-party guides for TheNinja-RPG: getting started, combat, farming,
    bloodlines, villages and ranks. Look up jutsu, items and bloodline stats in the{" "}
    <Link href="/manual" className="font-bold text-orange-500 hover:text-orange-700">
      game data encyclopedia
    </Link>
    .
  </p>
);

const GuideCard: React.FC<{ article: GuideSummary; isStaff: boolean }> = ({
  article,
  isStaff,
}) => {
  return (
    <div className="flex gap-3 rounded-lg border p-3">
      <Link href={`/guide/${article.slug}`} className="flex min-w-0 grow gap-3">
        <PageArt>
          <Image
            src={article.image || IMG_MANUAL_COMBAT}
            alt={article.title}
            width={256}
            height={128}
            className="h-20 w-32 shrink-0 rounded-md border object-cover"
          />
        </PageArt>
        <div className="min-w-0">
          <p className="font-bold leading-tight">{article.title}</p>
          {article.excerpt && (
            <p className="mt-1 line-clamp-3 text-sm">{article.excerpt}</p>
          )}
          {!article.published && (
            <p className="mt-1 text-xs font-bold text-orange-500">Draft</p>
          )}
        </div>
      </Link>
      {isStaff && (
        <Link
          href={`/guide/edit/${article.id}`}
          className="shrink-0 self-start text-muted-foreground hover:text-orange-500"
          aria-label={`Edit ${article.title}`}
        >
          <Pencil className="h-4 w-4" />
        </Link>
      )}
    </div>
  );
};

const GUIDE_CARD_SKELETONS = Array.from({ length: 4 }, (_, i) => `guide-skeleton-${i}`);
