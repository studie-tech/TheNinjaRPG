import { describe, expect, it } from "bun:test";
import { isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHtml } from "@/utils/parse";

const render = (html: string) =>
  renderToStaticMarkup(parseHtml(html) as React.ReactNode);

describe("parseHtml image dimensions", () => {
  it("reserves space for legacy images stored without dimensions", () => {
    const markup = render(
      '<p><img src="https://uploadthing.b-cdn.net/f/legacy.webp" /></p>',
    );
    expect(markup).toContain('width="512"');
    expect(markup).toContain('height="384"');
  });

  it("keeps dimensions authored on the image", () => {
    const markup = render(
      '<p><img src="https://uploadthing.b-cdn.net/f/sized.webp" width="240" height="180" /></p>',
    );
    expect(markup).toContain('width="240"');
    expect(markup).toContain('height="180"');
    expect(markup).not.toContain('width="512"');
  });

  it("does not invent a height when only a width was authored", () => {
    const markup = render(
      '<p><img src="https://uploadthing.b-cdn.net/f/wide.webp" width="200" /></p>',
    );
    expect(markup).toContain('width="200"');
    expect(markup).not.toContain('height="384"');
  });
});

describe("rich-text image delivery", () => {
  it("routes uploads through responsive CDN renditions and links to the original", () => {
    const source = "https://utfs.io/f/diagram.png";
    const markup = render(
      `<img src="${source}" width="2000" height="1000" alt="Crafting diagram">`,
    );
    expect(markup).toContain(
      'src="https://uploadthing.b-cdn.net/f/diagram.png?width=768"',
    );
    expect(markup).toContain("srcSet=");
    expect(markup).toContain("1280w");
    expect(markup).toContain(`href="${source}"`);
    expect(markup).toContain('width="2000"');
    expect(markup).toContain('height="1000"');
    expect(markup).toContain('loading="lazy"');
  });

  it("preserves authored destinations, decorative alternatives and external sources", () => {
    const markup = render(
      '<a href="/guide/example"><img src="https://example.com/image.gif" alt=""></a>',
    );
    expect(markup).toContain('href="/guide/example"');
    expect(markup).toContain('src="https://example.com/image.gif"');
    expect(markup).toContain('alt=""');
    expect(markup).not.toContain("srcSet=");
    expect(markup).not.toContain("Open original image");
  });
});

describe("parseHtml media attributes", () => {
  it("never passes a class to post images", () => {
    const markup = render(
      '<p><img src="https://uploadthing.b-cdn.net/f/a.webp" class="one" className="two" id="pic" /></p>',
    );
    expect(markup).not.toContain("one");
    expect(markup).not.toContain("two");
    expect(markup).toContain('id="pic"');
  });

  it("leaves unset image attributes out of the markup", () => {
    const image = render('<p><img src="https://uploadthing.b-cdn.net/f/a.webp" /></p>');
    expect(image).not.toContain(" id=");
    expect(image).toContain('alt="Post image"');
    expect(render('<p><img alt="x" /></p>')).not.toContain("src=");
  });

  it("clears failed responsive candidates before loading the fallback portrait", () => {
    const image = findElement(
      parseHtml('<img src="https://utfs.io/f/missing.webp">'),
      (element) => element.type === "img",
    );
    const target = {
      src: "missing",
      srcset: "missing 640w",
      sizes: "640px",
      onerror: () => undefined,
    };
    if (!image) throw new Error("Expected a rendered image");
    (image.props as React.ImgHTMLAttributes<HTMLImageElement>).onError?.({
      currentTarget: target,
    } as unknown as React.SyntheticEvent<HTMLImageElement>);
    expect(target.srcset).toBe("");
    expect(target.sizes).toBe("");
    expect(target.src).not.toBe("missing");
  });

  it("hands an iframe its class attribute", () => {
    const iframe = findElement(
      parseHtml(
        '<iframe src="https://www.youtube.com/embed/a" class="one" className="two"></iframe>',
      ),
      (element) =>
        (element.props as { "data-user-iframe"?: string })["data-user-iframe"] ===
        "true",
    );
    expect(iframe?.props).toEqual(
      expect.objectContaining({
        className: "one",
        sandbox: "allow-scripts allow-same-origin",
        allowFullScreen: false,
      }),
    );
  });
});

const findElement = (
  node: unknown,
  matches: (element: React.ReactElement) => boolean,
): React.ReactElement | undefined => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, matches);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement(node)) return undefined;
  if (matches(node)) return node;
  return findElement((node.props as { children?: unknown }).children, matches);
};
