// `/news`, `/forum` and the conversation pages are server-rendered, so `parseHtml`
// output has to survive `renderToString` without any DOM globals. The suite removes
// the preloaded jsdom globals it would otherwise inherit and restores them afterwards.

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { renderToString } from "react-dom/server";
import { Quote } from "@/components/ui/quote";
import { parseHtml } from "@/utils/parse";

const domGlobals = ["window", "document", "DOMParser"] as const;
const savedGlobals = new Map<string, PropertyDescriptor>();

beforeAll(() => {
  for (const key of domGlobals) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    if (descriptor) savedGlobals.set(key, descriptor);
    Reflect.deleteProperty(globalThis, key);
  }
});

afterAll(() => {
  for (const [key, descriptor] of savedGlobals)
    Object.defineProperty(globalThis, key, descriptor);
});

// parseHtml returns an array of nodes, so it needs a host element to render into.
const render = (html: string) => renderToString(<div>{parseHtml(html)}</div>);

describe("parseHtml during server rendering", () => {
  it("unwraps unavailable link destinations while preserving labels and formatting", () => {
    const html = render(
      '<p>Read <a href="[UNREACHABLE_URL]"><strong>the announcement</strong></a>.</p>',
    );
    expect(html).toContain("<strong>the announcement</strong>");
    expect(html).not.toContain("<a");
    expect(html).not.toContain("UNREACHABLE");
  });

  it("drops empty unavailable embeds and handles encoded marker destinations", () => {
    const html = render(
      '<a class="asp-embed-link" href="[UNREACHABLE_URL]"></a><a href="%5BUNREACHABLE_URL%5D">Label</a>',
    );
    expect(html).toBe("<div>Label</div>");
  });

  it("does not rewrite valid links that mention a marker in their path", () => {
    expect(render('<a href="/guide/[UNREACHABLE_URL]">Example</a>')).toContain(
      'href="/guide/[UNREACHABLE_URL]"',
    );
    expect(render('<a href="#combat">Combat</a>')).toContain('href="#combat"');
  });

  it("shows image alternative text without requesting an unavailable marker", () => {
    const html = render('<img src="[UNREACHABLE_URL]" alt="Combat map">');
    expect(html).toContain("Combat map");
    expect(html).not.toContain("<img");
  });

  it("explains standalone cleaner markers without inventing working links", () => {
    const html = render(
      "<p>Details: [UNREACHABLE_URL].</p><blockquote>[unreachable_img]</blockquote>",
    );
    expect(html).toContain("Details: Original link unavailable.");
    expect(html).toContain("Image unavailable");
    expect(html).not.toContain("UNREACHABLE");
    expect(html).not.toContain("<a");
  });

  it("preserves literal code and real URL text containing cleaner markers", () => {
    const html = render(
      "<p>https://example.com/[UNREACHABLE_URL] /guide/[UNREACHABLE_IMG]</p><pre><span>[UNREACHABLE_URL]</span></pre><code>[UNREACHABLE_IMG]</code>",
    );
    expect(html).toContain("https://example.com/[UNREACHABLE_URL]");
    expect(html).toContain("/guide/[UNREACHABLE_IMG]");
    expect(html).toContain("<span>[UNREACHABLE_URL]</span>");
    expect(html).toContain("<code>[UNREACHABLE_IMG]</code>");
    expect(html).not.toContain("unavailable");
  });

  it("preserves markers anywhere inside complete literal URLs", () => {
    const html = render(
      "<p>https://example.com/archive.[UNREACHABLE_URL] www.example.com/archive.[UNREACHABLE_IMG] /archive.[UNREACHABLE_URL]</p>",
    );
    expect(html).toContain("https://example.com/archive.[UNREACHABLE_URL]");
    expect(html).toContain("www.example.com/archive.[UNREACHABLE_IMG]");
    expect(html).toContain("/archive.[UNREACHABLE_URL]");
    expect(html).not.toContain("unavailable");
  });

  it("renders a blockquote without needing a DOM", () => {
    expect([typeof window, typeof document, typeof DOMParser]).toEqual([
      "undefined",
      "undefined",
      "undefined",
    ]);
    expect(() => render("<blockquote>hello</blockquote>")).not.toThrow();
  });

  it("keeps the quoted text", () => {
    expect(render('<blockquote author="Bob">hello there</blockquote>')).toContain(
      "hello there",
    );
  });

  it("decodes entities in quoted text", () => {
    expect(render("<blockquote>a &amp; b</blockquote>")).toContain("a &amp; b");
  });

  it("renders the quote author", () => {
    expect(render('<blockquote author="Bob">hi</blockquote>')).toContain("Bob");
  });

  it("shows an image inside an attributed quote", () => {
    const html = render(
      '<blockquote author="Bob" date="11/05/2026"><img src="https://utfs.io/f/shot.png" width="300" height="200"></blockquote>',
    );
    expect(html).toMatch(/Quoted from (<!-- -->)?Bob/);
    expect(html).toMatch(
      /<img[^>]+src="https:\/\/uploadthing\.b-cdn\.net\/f\/shot\.png\?width=300"/,
    );
  });

  it("keeps the quoted text and formatting around a quoted image", () => {
    const html = render(
      '<blockquote author="Bob"><p>look <strong>here</strong> &amp; there</p><img src="https://utfs.io/f/a.png"></blockquote>',
    );
    expect(html).toContain("<strong>here</strong>");
    expect(html).toContain("&amp; there");
    expect(html).toMatch(
      /<img[^>]+src="https:\/\/uploadthing\.b-cdn\.net\/f\/a\.png\?width=768"/,
    );
  });

  it("keeps escaped markup inside a quote as text", () => {
    const html = render('<blockquote author="Bob"><p>a &lt;b&gt; "c"</p></blockquote>');
    expect(html).toContain("a &lt;b&gt;");
    expect(html).not.toContain("<b>");
  });

  it("renders HTML strings supplied by the quote composer", () => {
    const html = renderToString(
      <Quote author="Bob">{"<p>look <strong>here</strong></p>"}</Quote>,
    );
    expect(html).toContain("<strong>here</strong>");
  });

  it("applies post media transforms and filtering inside attributed quotes", () => {
    const content =
      '<h1>Heading</h1><script>alert(1)</script><iframe src="https://example.com/embed"></iframe><iframe src="https://www.youtube.com/embed/id"></iframe>[conceptart:gallery-1]';
    expect(parseHtml(`<blockquote author="Bob">${content}</blockquote>`)).toMatchObject(
      [{ type: Quote, props: { children: parseHtml(content) } }],
    );
  });

  it("offers a jump to the quoted message when the quote names it", () => {
    const html = render(
      '<blockquote author="Bob" date="11/05/2026" data-comment-id="c1">hi</blockquote>',
    );
    expect(html).toMatch(
      /<button[^>]+aria-label="Jump to the quoted message from Bob"/,
    );
  });

  it("shows an older quote without a jump", () => {
    expect(
      render('<blockquote author="Bob" date="11/05/2026">hi</blockquote>'),
    ).not.toContain("<button");
  });

  it("survives a blockquote nested inside a blockquote", () => {
    expect(() =>
      render("<blockquote>outer <blockquote>inner</blockquote></blockquote>"),
    ).not.toThrow();
  });

  it("drops attributes that reach React as handlers, React props or raw HTML", () => {
    const html = render(
      '<x-foo onclick="alert(1)" ref="r" key="k" children="kid" dangerouslySetInnerHTML="x" data-ok="1">text</x-foo>',
    );
    expect(html).toContain('data-ok="1"');
    expect(html).toContain("text");
    expect(html).not.toMatch(/onclick|ref=|key=|kid|dangerously/i);
  });

  it("drops SVG animations and leaves script links to React's URL guard", () => {
    const html = render(
      '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a><animate attributeName="href" to="javascript:alert(1)"/></svg>',
    );
    expect(html).not.toContain("<animate");
    expect(html).not.toContain("javascript:alert(1)");
  });

  it("wraps tables in a scroll box and gives their cells borders and padding", () => {
    const html = render(
      "<table>\n  <thead><tr><th>Rank</th><th>Cap</th></tr></thead>\n  <tbody>\n    <tr><td>Genin</td><td>60,000</td></tr>\n  </tbody>\n</table>",
    );
    expect(html).toContain(
      '<div class="my-2 max-w-full overflow-x-auto"><table class="w-full border-collapse text-sm">',
    );
    expect(html).toContain(
      '<th class="border bg-popover px-2 py-1 text-left font-bold">Rank</th>',
    );
    expect(html).toContain('<td class="border px-2 py-1">60,000</td>');
  });
});
