import { Fragment } from "react";
import ContentBox from "@/layout/ContentBox";
import { GuideToc } from "@/layout/GuideArticleView";
import { GAME_RULES, type RuleText, ruleAnchorId } from "@/libs/gameRules";

/** Render the same authoritative policy supplied to moderation, retaining public rule anchors. */
export function GameRulesScreen() {
  return (
    <ContentBox title="Game Rules">
      <div>
        {GAME_RULES.map((block, index) => (
          <Fragment key={block.id}>
            {index === 1 && (
              <nav aria-label="On this page" className="my-3 rounded-lg border p-3">
                <p className="font-bold">On this page</p>
                <GuideToc headings={RULE_TOC} />
              </nav>
            )}
            {block.kind === "heading" ? (
              block.level === 2 ? (
                <h2
                  id={ruleAnchorId(block.number)}
                  className="scroll-mt-[80px] pt-2 text-xl font-bold"
                >
                  {block.number}. {block.title}
                </h2>
              ) : (
                <h3
                  id={ruleAnchorId(block.number)}
                  className="scroll-mt-[80px] pt-3 pl-3 text-lg font-bold"
                >
                  {block.number} {block.title}
                </h3>
              )
            ) : block.kind === "paragraph" ? (
              <p className={block.indented ? "my-2 pl-3" : "my-2"}>
                <RuleContent content={block.content} />
              </p>
            ) : block.kind === "list" ? (
              <ul className="list-disc pl-5">
                {block.items.map((content) => (
                  <li key={JSON.stringify(content)}>
                    <RuleContent content={content} />
                  </li>
                ))}
              </ul>
            ) : (
              <hr className="my-2" />
            )}
          </Fragment>
        ))}
      </div>
    </ContentBox>
  );
}

const RuleContent = ({ content }: { content: RuleText }) =>
  content.map((part, index) =>
    typeof part === "string" ? (
      part
    ) : (
      <b key={`${index}-${part.strong}`}>{part.strong}</b>
    ),
  );

const RULE_TOC = GAME_RULES.flatMap((block) =>
  block.kind === "heading" && block.level === 2
    ? [
        {
          id: ruleAnchorId(block.number),
          text: `${block.number}. ${block.title}`,
          level: 2 as const,
        },
      ]
    : [],
);
