"use client";

import { ArrowUpRight } from "lucide-react";
import {
  CS_CARD_URL,
  CS_KEYART_URL,
  IMG_KESSEN_HALL_HERO,
  IMG_KESSEN_MINIGAME_TILE,
  IMG_MANUAL_TOWER_UPGRADES,
  SB_CARD_URL,
  SB_KEYART_URL,
  TD_STAGE_IMAGE_URLS,
} from "@/drizzle/constants";
import Image from "@/layout/Image";
import { ImageLinkGrid } from "@/layout/ImageLinkGrid";
import Link from "@/layout/Link";
import { useUserDataSelector } from "@/utils/UserContext";

/**
 * Every minigame as a tile that opens straight into play. The /minigames page (Wake
 * Island's Minigames building) and the manual's Minigames section both show it.
 */
export const MinigameGrid = ({
  priority,
  featured,
}: {
  priority?: boolean;
  featured?: boolean;
}) => {
  const { data: username } = useUserDataSelector((profile) => profile.username);
  const extra = username === "Terriator" && (
    <Link
      href="/minigames/shinobi-struggle"
      className={
        featured
          ? "col-span-full flex items-center gap-3 rounded-xl border border-amber-500/50 bg-slate-900 p-3 font-serif text-xl font-bold text-amber-100 hover:border-amber-300"
          : "flex min-w-0 flex-col items-center"
      }
    >
      <span
        className={
          featured
            ? "px-2 text-3xl text-amber-200"
            : "grid aspect-square w-[125px] max-w-full place-items-center rounded-2xl border-2 border-amber-300 bg-slate-900 text-6xl text-amber-200 hover:opacity-50"
        }
        aria-hidden="true"
      >
        忍
      </span>
      <p className="w-full wrap-break-word">Shinobi Struggle</p>
    </Link>
  );
  if (!featured)
    return (
      <ImageLinkGrid priority={priority} entries={MINIGAMES}>
        {extra}
      </ImageLinkGrid>
    );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {MINIGAMES.map(({ href, label, art, tagline }) => (
        <Link
          key={href}
          href={href}
          aria-label={label}
          className="group relative isolate flex h-[clamp(110px,17dvh,180px)] items-end overflow-hidden rounded-xl border border-[#dfb574]/50 p-4 shadow-lg hover:border-[#ffdb96] focus-visible:outline-2 focus-visible:outline-amber-300 sm:h-[clamp(130px,26dvh,250px)] sm:p-6"
        >
          <Image
            alt=""
            width={620}
            height={330}
            src={art}
            className="absolute inset-0 -z-20 size-full object-cover group-hover:scale-105 motion-safe:transition-transform motion-safe:duration-500"
          />
          <span className="absolute inset-0 -z-10 bg-gradient-to-t from-[#081322] via-[#081322]/35 to-transparent" />
          <span className="flex-1 text-sm font-semibold text-[#f3ce8e]">
            {tagline}
            <strong className="block font-serif text-3xl text-[#fff6e6] sm:text-4xl">
              {label}
            </strong>
          </span>
          <ArrowUpRight
            aria-hidden
            className="size-8 rounded-full border border-amber-100/40 bg-slate-950/60 p-1 text-amber-100 group-hover:bg-amber-200 group-hover:text-slate-950"
          />
        </Link>
      ))}
      {extra}
    </div>
  );
};

/** Shared arcade destinations, menu icons and scene backdrops. */
const MINIGAMES = [
  {
    name: "towerDefense",
    art: TD_STAGE_IMAGE_URLS.Dawn,
    tagline: "Survive the waves",
    label: "Tower Defense",
    img: IMG_MANUAL_TOWER_UPGRADES,
    href: "/towerDefense",
  },
  {
    name: "chakraStorm",
    art: CS_KEYART_URL,
    tagline: "Master the elements",
    label: "Chakra Storm",
    img: CS_CARD_URL,
    href: "/chakraStorm",
  },
  {
    name: "silentBlade",
    art: SB_KEYART_URL,
    tagline: "Infiltrate unseen",
    label: "Silent Blade",
    img: SB_CARD_URL,
    href: "/silentBlade",
  },
  {
    name: "kessen",
    art: IMG_KESSEN_HALL_HERO,
    tagline: "Win the card duel",
    label: "Kessen",
    img: IMG_KESSEN_MINIGAME_TILE,
    href: "/kessen",
  },
];
