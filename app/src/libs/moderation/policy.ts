import { createHash } from "node:crypto";
import { GAME_RULES, type RuleText } from "@/libs/gameRules";

const text = (content: RuleText) =>
  content.map((part) => (typeof part === "string" ? part : part.strong)).join("");
const policyText = GAME_RULES.map((block) =>
  block.kind === "heading"
    ? `${block.number} ${block.title}`
    : block.kind === "paragraph"
      ? text(block.content)
      : block.kind === "list"
        ? block.items.map((item) => `- ${text(item)}`).join("\n")
        : "",
).join("\n\n");

/** Content-derived provenance identifies the exact public rules used by a recommendation. */
export const MODERATION_POLICY = {
  source: "/rules",
  version: createHash("sha256").update(policyText).digest("hex"),
  text: policyText,
};
