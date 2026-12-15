import type { KessenNpc } from "@/libs/kessen/npcs";
import type { KessenCard } from "@/libs/kessen/types";
import type {
  GauntletChapter,
  KessenGauntletConfiguration,
  KessenGauntletOpponent,
} from "@/validators/kessenGauntlet";

export const EMPTY_KESSEN_GAUNTLET: KessenGauntletConfiguration = {
  mapImage: "",
  boardImage: "",
  opponents: [],
};

/** Read chapters in order, with the root configuration as the first chapter. */
export const gauntletChapters = ({
  chapters,
  ...first
}: KessenGauntletConfiguration): GauntletChapter[] => [first, ...(chapters ?? [])];
/** Preserve persisted legacy keys and scope stable opponent slots to their chapter. */
export const opponentKey = (
  c: GauntletChapter,
  o: KessenGauntletOpponent,
): `gauntlet:${string}` =>
  o.id ? `gauntlet:${c.id ?? "circuit"}:${o.id}` : `gauntlet:${o.legacyId ?? o.aiId}`;

/** Permanent chapter records preserve completion when staff expand the roster. */
export const chapterProgress = (
  configuration: KessenGauntletConfiguration,
  rows: readonly { npcKey: string; firstWinAt: Date | null }[],
) => {
  const beaten = new Set(rows.filter((row) => row.firstWinAt).map((row) => row.npcKey));
  let lockReason: string | null = beaten.has("kazehiko") ? null : "Beat Kazehiko.";
  return gauntletChapters(configuration)
    .filter((c) => c.published !== false && c.opponents.length)
    .map((c) => {
      const id = c.id ?? "circuit";
      const keys = c.opponents.map((o) => opponentKey(c, o));
      const count = keys.filter((key) => beaten.has(key)).length;
      const complete = beaten.has("chapter:" + id) || count === keys.length;
      const name = c.name ?? "Gauntlet";
      const result = {
        id,
        name,
        description: c.description,
        mapImage: c.mapImage,
        keys,
        count,
        complete,
        lockReason: complete && beaten.has("kazehiko") ? null : lockReason,
        completion: c.completion ?? [],
      };
      if (!complete && !lockReason) lockReason = `Defeat every opponent in ${name}.`;
      return result;
    });
};

/** Resolve staff opponents against current AI identities and the live card catalog. */
export const gauntletNpcs = (
  configuration: KessenGauntletConfiguration,
  ais: readonly {
    userId: string;
    username: string;
    avatar: string | null;
    npcTitle: string;
  }[],
  cards: readonly Pick<KessenCard, "id" | "kind" | "faction">[],
): KessenNpc[] =>
  configuration.opponents.flatMap((opponent) => {
    const ai = ais.find((entry) => entry.userId === opponent.aiId);
    const leader = cards.find(
      (card) => card.id === opponent.leaderId && card.kind === "LEADER",
    );
    if (!ai || !leader || leader.faction === "NEUTRAL") return [];
    return [
      {
        key: opponentKey(configuration, opponent),
        chapter: {
          id: configuration.id ?? "circuit",
          name: configuration.name ?? "Gauntlet",
          keys: configuration.opponents.map((o) => opponentKey(configuration, o)),
          items: configuration.completion ?? [],
        },
        dropCardIds: opponent.dropCardIds,
        repeat: opponent.repeat,
        name: ai.username,
        title: ai.npcTitle || "Gauntlet Challenger",
        location: opponent.location,
        image: ai.avatar ?? "",
        divineImage: null,
        faction: leader.faction,
        boss: false,
        champion: false,
        teaches: [],
        position: { x: opponent.x, y: opponent.y },
        unlock: { kind: "beat", npcs: ["kazehiko"] },
        standard: {
          tier: opponent.tier,
          deck: { leaderId: opponent.leaderId, cards: opponent.cards },
          rules: {},
          houseRule: null,
          dropTable:
            opponent.dropTable === "NONE"
              ? null
              : (opponent.dropTable ??
                (opponent.tier === "GENIN"
                  ? "NOVICE"
                  : opponent.tier === "CHUNIN"
                    ? "ADEPT"
                    : "MASTER")),
          firstWin: { items: opponent.firstWin ?? [], choice: null },
        },
        ascended: null,
        barks: {
          matchStart: "Ready when you are.",
          firstPass: "Your move.",
          roundWon: "A well-played round.",
          roundLost: "Well played.",
          matchWon: "Until our next match.",
          matchLost: "A worthy victory.",
        },
        aiProfile: { passLeadOffset: 0, lambdaScale: 100, signatures: [] },
      },
    ];
  });
