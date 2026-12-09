import { format } from "date-fns";
import { decodeHTML, encodeXML } from "entities";
import sanitizeHtml from "sanitize-html";

const sanitizeOptions: sanitizeHtml.IOptions = {
  allowedTags: sanitizeHtml.defaults.allowedTags.concat([
    "img",
    "blockquote",
    "iframe",
  ]),
  allowedAttributes: {
    ...sanitizeHtml.defaults.allowedAttributes,
    img: ["src", "alt", "width", "height"],
    p: ["style"],
    div: ["style"],
    span: ["style"],
    h2: ["id"],
    h3: ["id"],
    blockquote: ["author", "date"],
    iframe: [
      "src",
      "width",
      "height",
      "title",
      "allow",
      "allowfullscreen",
      "frameborder",
      "class",
      "id",
      "style",
    ],
  },
  allowedStyles: {
    "*": {
      color: [
        /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*[\d.]+[\s,]+[\d.]+[\s,]+[\d.]+[\s,\d.]*\)|hsla?\(\s*[\d.]+[\s,]+[\d.%]+[\s,]+[\d.%]+[\s,\d.]*\)|[a-zA-Z]+)$/,
      ],
      "text-align": [/^(left|right|center|justify)$/],
      "font-weight": [/^\d+$|^bold$|^normal$/],
      "font-style": [/^(italic|normal)$/],
      "text-decoration": [/^(underline|line-through|none)$/],
    },
  },
};

/** Sanitize with the shared allowlist, optionally transforming parsed text. */
const sanitize = (
  html: string,
  hooks?: Pick<sanitizeHtml.IOptions, "textFilter" | "onOpenTag" | "onCloseTag">,
) => sanitizeHtml(html, { ...sanitizeOptions, ...hooks });

export default sanitize;

/** Plain text must not be interpreted as markup when opening an existing draft. */
export const richTextInput = (value: string): { html: string } | { text: string } =>
  /<\/?[a-z][^>]*>/i.test(value) ? { html: sanitize(value) } : { text: value };

const PLAIN_TEXT_SEPARATOR_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "br",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "script",
  "style",
  "table",
  "td",
  "th",
  "tr",
  "ul",
]);

const htmlToText = (html: string, breakText: string, collapse: RegExp | null) => {
  let needsBreak = false;
  const text = sanitizeHtml(html, {
    allowedTags: [],
    allowedAttributes: {},
    onOpenTag: (tagName) => {
      if (PLAIN_TEXT_SEPARATOR_TAGS.has(tagName)) needsBreak = true;
    },
    onCloseTag: (tagName) => {
      if (PLAIN_TEXT_SEPARATOR_TAGS.has(tagName)) needsBreak = true;
    },
    textFilter: (chunk) => {
      if (!needsBreak) return chunk;
      needsBreak = false;
      return `${breakText}${chunk}`;
    },
  });

  const decoded = decodeHTML(text);
  return collapse
    ? decoded.replace(/\r\n?/g, "\n").replace(collapse, " ").trim()
    : decoded.trim();
};

/** Converts stored HTML to normalized text without retaining script/style contents. */
export const htmlToPlainText = (html: string) => htmlToText(html, " ", /\s+/g);

/** Visible text for moderation: inline tags vanish, block/br stay as line breaks. */
export const htmlToModerationText = (
  html: string,
  options?: { preserveWhitespace?: boolean },
) => htmlToText(html, "\n", options?.preserveWhitespace ? null : /[^\S\n]+/g);

/**
 * Strict sanitizer for variant description/battleDescription fields.
 * Uses sanitize-html defaults (no img or iframe) to prevent tracking pixels
 * when the text is rendered via dangerouslySetInnerHTML in the combat log.
 */
export const sanitizeVariantText = (html: string) =>
  sanitizeHtml(html, {
    allowedTags: sanitizeHtml.defaults.allowedTags,
    allowedAttributes: sanitizeHtml.defaults.allowedAttributes,
  });

export const stripBlockquotes = (html: string) =>
  sanitizeHtml(html, {
    ...sanitizeOptions,
    exclusiveFilter: (frame) => frame.tag === "blockquote",
  });

/**
 * Sanitized markup of an attached comment with nested quotes removed. Escaped metadata
 * keeps the jump ID server-built; append this only after sanitizing the authored reply.
 */
export const buildQuoteBlock = (quote: {
  id: string;
  username?: string | null;
  createdAt: Date;
  content: string;
}) =>
  `<blockquote author="${encodeXML(quote.username || "Unknown")}" date="${format(quote.createdAt, "MM/dd/yyyy")}" data-comment-id="${encodeXML(quote.id)}">${stripBlockquotes(quote.content)}</blockquote>`;

/** Preserve link and supported embed destinations as untrusted evidence. */
export const moderationLinks = (html: string): string[] => {
  const links: string[] = [];
  const preserveDestination: sanitizeHtml.Transformer = (tagName, attribs) => {
    const destination = tagName === "a" ? attribs.href : attribs.src;
    if (destination) links.push(destination);
    return { tagName, attribs };
  };
  sanitizeHtml(html, {
    transformTags: {
      a: preserveDestination,
      img: preserveDestination,
      iframe: preserveDestination,
    },
  });
  return [...new Set(links)];
};

export const htmlToModerationInput = (html: string) => {
  const links = moderationLinks(html);
  return [
    htmlToModerationText(html),
    ...links.map((link) => `Link destination: ${link}`),
  ].join("\n");
};

/** Render quoted moderation evidence without resource tags, styles, or clickable destinations. */
export const sanitizeModerationEvidenceMarkup = (html: string) =>
  sanitizeHtml(html, {
    allowedTags: [
      "p",
      "div",
      "span",
      "br",
      "blockquote",
      "b",
      "strong",
      "i",
      "em",
      "u",
      "s",
      "del",
      "ul",
      "ol",
      "li",
      "pre",
      "code",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "hr",
      "table",
      "thead",
      "tbody",
      "tr",
      "td",
      "th",
    ],
    allowedAttributes: { blockquote: ["author", "date"] },
    // Keep application embed shortcuts as text when the post parser runs.
    textFilter: (text) => text.replace(/\[conceptart:/g, "&#91;conceptart:"),
  });
