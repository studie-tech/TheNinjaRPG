import type { ReactNode } from "react";
import Image from "@/layout/Image";
import { PageArt } from "@/layout/PageArt";

/**
 * A signed-in player's way into a minigame run: a painting of where it plays, what it is,
 * the player's record there and one large start button, with optional details below.
 */
export const MiniGameStartCard = (props: {
  /** The section's accessible name. */
  label: string;
  image: string;
  eyebrow: ReactNode;
  title: ReactNode;
  /** The player's record here, or what the run asks when there is none. */
  detail: ReactNode;
  /** The start button, styled with `MINIGAME_START_BUTTON_CLASS`. */
  action: ReactNode;
  /** Run options and notices under the main row. */
  children?: ReactNode;
}) => (
  <section
    aria-label={props.label}
    className="bg-card @container space-y-3 rounded-xl border-2 border-amber-500/70 p-3"
  >
    {/* Painting, text and button share a row from about 400px of card (34rem). */}
    <div className="flex flex-col gap-3 @[34rem]:flex-row @[34rem]:items-center">
      <PageArt>
        <Image
          src={props.image}
          alt=""
          width={480}
          height={320}
          className="h-24 w-full rounded-lg object-cover @[34rem]:h-20 @[34rem]:w-32"
        />
      </PageArt>
      <div className="min-w-0 flex-1">
        <p className="text-muted-foreground text-sm font-semibold">{props.eyebrow}</p>
        <p className="text-xl leading-tight font-black">{props.title}</p>
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 text-sm">
          {props.detail}
        </div>
      </div>
      {props.action}
    </div>
    {props.children}
  </section>
);

/** The start button's look, for a `Button size="lg"` passed as the card's action. */
export const MINIGAME_START_BUTTON_CLASS =
  "bg-amber-500 text-lg font-bold text-black hover:bg-amber-400";
