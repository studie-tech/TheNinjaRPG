import { notFound } from "next/navigation";
import ContentDetail from "@/layout/ContentDetail";
import { fetchGuideForContent } from "@/queries/guide";
import { getJutsu } from "@/screens/manual/jutsu/JutsuDetailScreen.metadata";
import { drizzleDB } from "@/server/db";

/** Render the manual jutsu screen independently of its route adapter. */
export async function JutsuDetailScreen(props: Props) {
  const { jutsuid } = props.params;
  const [jutsu, guide] = await Promise.all([
    getJutsu(jutsuid),
    fetchGuideForContent(drizzleDB, "jutsu", jutsuid),
  ]);
  if (!jutsu) notFound();
  return (
    <ContentDetail
      item={jutsu}
      title={jutsu.name}
      subtitle={`${jutsu.jutsuRank} rank ${jutsu.jutsuType.toLowerCase()} jutsu`}
      backHref="/manual/jutsu"
      showEdit="jutsu"
      guide={guide ? { href: `/guide/${guide.slug}`, title: guide.title } : undefined}
    />
  );
}

type Props = { params: { jutsuid: string } };
