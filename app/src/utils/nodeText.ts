import { isValidElement, type ReactNode } from "react";

/** Read the words of a formatted lesson or speech bubble, ignoring inline icons. */
export const nodeText = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join(" ");
  if (isValidElement<{ children?: ReactNode }>(node))
    return nodeText(node.props.children);
  return "";
};

/** Flatten lesson emphasis and inline icons without adding gaps before punctuation. */
export const dialogueText = (line: ReactNode) =>
  nodeText(line)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .replace(/ ([.,!?;:])/g, "$1")
    .trim();
