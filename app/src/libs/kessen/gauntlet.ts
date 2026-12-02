import type { KessenNpc } from "@/libs/kessen/npcs";
import type { KessenCard } from "@/libs/kessen/types";
import type { KessenGauntletConfiguration } from "@/validators/kessenGauntlet";

export const EMPTY_KESSEN_GAUNTLET: KessenGauntletConfiguration = {
  mapImage: "",
  boardImage: "",
  opponents: [],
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
        key: `gauntlet:${ai.userId}`,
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
            opponent.tier === "GENIN"
              ? "NOVICE"
              : opponent.tier === "CHUNIN"
                ? "ADEPT"
                : "MASTER",
          firstWin: { items: [], choice: null },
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
