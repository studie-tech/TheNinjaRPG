import { expect, test } from "bun:test";
import {
  buildQuoteBlock,
  htmlToPlainText,
  sanitizeForStaffView,
  sanitizeStoredForStaffView,
  stripBlockquotes,
} from "@/utils/sanitize";

const normalizeWhitespace = (value: string) => value.replace(/\s+/g, " ").trim();

test("stripBlockquotes removes blockquotes and their nested content", () => {
  expect(
    normalizeWhitespace(
      stripBlockquotes(
        'Intro <blockquote author="A">Parent <blockquote author="B">Child</blockquote></blockquote> More',
      ),
    ),
  ).toBe("Intro More");
});

test("stripBlockquotes removes multiple sibling blockquotes", () => {
  expect(
    normalizeWhitespace(
      stripBlockquotes(
        'Start <blockquote author="A">First</blockquote><blockquote author="B">Second</blockquote> End',
      ),
    ),
  ).toBe("Start End");
});

test("stripBlockquotes returns an empty string for empty or quote-only input", () => {
  expect(stripBlockquotes("")).toBe("");
  expect(
    stripBlockquotes(
      '<blockquote author="A" date="04/12/2026">Only quote</blockquote>',
    ),
  ).toBe("");
});

test("stripBlockquotes preserves text adjacent to removed quotes", () => {
  expect(
    normalizeWhitespace(
      stripBlockquotes('Before<blockquote author="A">Quote</blockquote>After'),
    ),
  ).toBe("BeforeAfter");
});

test("stripBlockquotes preserves non-quote sanitized html", () => {
  expect(stripBlockquotes("<p>Hello <strong>there</strong></p>")).toBe(
    "<p>Hello <strong>there</strong></p>",
  );
});

test("stripBlockquotes preserves non-quote media tags around blockquotes", () => {
  expect(
    stripBlockquotes(
      '<img src="avatar.png" /><blockquote author="A">Quoted</blockquote><iframe src="https://example.com/embed"></iframe>',
    ),
  ).toBe('<img src="avatar.png" /><iframe src="https://example.com/embed"></iframe>');
});

test("htmlToPlainText parses entities and separates block content", () => {
  expect(htmlToPlainText("<p>Don&apos;t<br>fight</p><p>AT&amp;T &copy; 2026</p>")).toBe(
    "Don't fight AT&T © 2026",
  );
});

test("htmlToPlainText discards script and style contents", () => {
  expect(
    htmlToPlainText(
      "<script>alert('x')</script><style>.hidden{display:none}</style><p>Visible</p>",
    ),
  ).toBe("Visible");
});

test("buildQuoteBlock stores the author and date without nested quotes", () => {
  expect(
    buildQuoteBlock({
      id: "comment-1",
      username: "Terriator",
      createdAt: new Date(2026, 0, 31),
      content: "<blockquote>Old</blockquote><p>New</p>",
    }),
  ).toBe(
    '<blockquote author="Terriator" date="01/31/2026" data-comment-id="comment-1"><p>New</p></blockquote>',
  );
});

test("buildQuoteBlock names a deleted author Unknown", () => {
  expect(
    buildQuoteBlock({
      id: "comment-2",
      username: null,
      createdAt: new Date(2026, 0, 31),
      content: "x",
    }),
  ).toContain('author="Unknown"');
});

test("sanitizeForStaffView keeps images served by the game's own media hosts", () => {
  const uploads = [
    "https://uploadthing.b-cdn.net/f/a.png",
    "https://tnr-storage-cdn.b-cdn.net/b.webp",
    "https://ui0arpl8sm.ufs.sh/f/c.png",
  ];
  for (const src of uploads) {
    expect(sanitizeForStaffView(`<p><img src="${src}" alt="Uploaded image"></p>`)).toBe(
      `<p><img src="${src}" alt="Uploaded image" /></p>`,
    );
  }
});

test("sanitizeForStaffView turns images and embeds from other hosts into links", () => {
  const html = sanitizeForStaffView(
    '<p>See <img src="https://tracker.example/pixel.gif" width="1" height="1"> and <img src="http://uploadthing.b-cdn.net/f/a.png"> <iframe src="https://tracker.example/embed"></iframe> <img src="https://utfs.io/f/other-app.png"></p>',
  );
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<iframe");
  expect(html).toContain(
    '<a href="https://tracker.example/pixel.gif">https://tracker.example/pixel.gif</a>',
  );
  expect(html).toContain(
    '<a href="https://tracker.example/embed">https://tracker.example/embed</a>',
  );
  expect(html).toContain('<a href="https://utfs.io/f/other-app.png">');
});

test("sanitizeForStaffView drops image sources that are not web addresses", () => {
  const html = sanitizeForStaffView('<p><img src="javascript:alert(1)"><img></p>');
  expect(html).toBe("<p><a></a><a></a></p>");
});

test("sanitizeStoredForStaffView keeps attached quote metadata and links other hosts", () => {
  const quote =
    '<blockquote author="A" date="01/02/2026" data-comment-id="c1">Earlier</blockquote>';
  const html = sanitizeStoredForStaffView(
    `${quote}<p><img src="https://tracker.example/pixel.gif"></p>`,
  );
  expect(html).toContain(quote);
  expect(html).not.toContain("<img");
  expect(sanitizeForStaffView(quote)).not.toContain("data-comment-id");
});
