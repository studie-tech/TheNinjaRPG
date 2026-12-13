import { describe, expect, it } from "bun:test";
import { TOTAL_MASTERY_CAP, USER_CAPS } from "@/drizzle/constants";
import { COMBAT_EFFECT_PREVENTS } from "@/libs/combat/prevention";
import { getGuideConstantReferences } from "@/libs/guide/references";
import { refreshGuideReferenceTables } from "@/libs/guide/referenceTables";
import sanitize from "@/utils/sanitize";

describe("live guide references", () => {
  it.each(["", "<p>Staff explanation</p>"])(
    "replaces a sanitized snapshot without dropping staff writing or tables (%j)",
    (staffProse) => {
      const stored = sanitize(
        `<p>Before</p><h2 id="guide-reference-price">Prices</h2>${staffProse}<table><tr><td>old</td></tr></table><h2>Authored comparison</h2><table><tr><td>Staff comparison</td></tr></table><p>After</p>`,
      );
      const tables = [
        {
          key: "price",
          title: "Current prices",
          columns: ["Item"],
          rows: [
            [{ text: "<script>Named & safe</script>", href: '/manual/item/one"two' }],
          ],
        },
      ];
      const rendered = refreshGuideReferenceTables(stored, tables);
      expect(rendered).toContain("Before");
      expect(rendered).toContain("After");
      expect(rendered).toContain(staffProse);
      expect(rendered).toContain(`Current prices</h2>${staffProse}<table>`);
      expect(rendered).toContain("Authored comparison");
      expect(rendered).toContain("<table><tr><td>Staff comparison</td></tr></table>");
      expect(rendered.match(/id="guide-reference-price"/g)).toHaveLength(1);
      expect(rendered).not.toContain(">old<");
      expect(rendered).not.toContain("<script>");
      expect(rendered).toContain("&lt;script&gt;");
      expect(rendered).toContain("one&quot;two");
      expect(rendered.indexOf("Current prices")).toBeLessThan(
        rendered.indexOf("After"),
      );
      expect(refreshGuideReferenceTables(rendered, tables)).toBe(rendered);
    },
  );
  it.each([
    ["h2", ""],
    ["h3", ""],
    ["h2", "<table><tr><td>unfinished</td></tr>"],
  ])(
    "preserves a separate authored %s section after %j",
    (heading, unfinishedTable) => {
      const stored = `<h2 id="guide-reference-price">Prices</h2><p>Staff explanation</p>${unfinishedTable}<${heading}>Authored comparison</${heading}><table><tr><td>Staff comparison</td></tr></table><p>After</p>`;
      const tables = [
        {
          key: "price",
          title: "Current prices",
          columns: ["Item"],
          rows: [["Current item"]],
        },
      ];
      const rendered = refreshGuideReferenceTables(stored, tables);
      expect(rendered).toStartWith(stored);
      expect(rendered).toContain("Current prices");
      expect(rendered).toContain("Current item");
      expect(refreshGuideReferenceTables(rendered, tables)).toBe(rendered);
    },
  );
  it("adds a missing reference and remains idempotent on another render", () => {
    const tables = getGuideConstantReferences("training");
    const rendered = refreshGuideReferenceTables("<p>Train</p>", tables);
    expect(refreshGuideReferenceTables(rendered, tables)).toBe(rendered);
    expect(rendered).toContain(TOTAL_MASTERY_CAP.toLocaleString("en-US"));
    expect(rendered).toContain("DIAMOND");
  });
  it("uses rank definitions and the actual directional bracket predicate", () => {
    const caps = getGuideConstantReferences("stat-caps").find(
      (t) => t.key === "combat-caps",
    );
    expect(caps?.rows.find((r) => r[0] === "CHUNIN")?.[1]).toBe(
      USER_CAPS.CHUNIN.STATS_CAP,
    );
    const eligibility = getGuideConstantReferences("bracket-system").find(
      (t) => t.key === "pvp-eligibility",
    );
    expect(eligibility?.rows.find((r) => r[0] === 2)?.[1]).toContain("1");
    expect(eligibility?.rows.find((r) => r[0] === 8)?.[1]).toBe("7, 8");
  });
  it("keeps Move Prevent negative and includes AP control and modern combat tags", () => {
    const negative = getGuideConstantReferences("cleansable-tags")[0]?.rows.flat();
    const positive = getGuideConstantReferences("clearable-tags")[0]?.rows.flat();
    expect(negative).toContain("moveprevent");
    expect(negative).toContain("puppet");
    expect(negative).toContain("stun");
    expect(positive).not.toContain("moveprevent");
    expect(positive).toContain("siphon");
    expect(positive).toContain("parry");
    const order = getGuideConstantReferences("combat-tag-priority")[0]?.rows.flat();
    expect(order).toContain("diffuse");
    expect(order).toContain("puppet");
    expect(COMBAT_EFFECT_PREVENTS.reflect).toBe("buffprevent");
    expect(COMBAT_EFFECT_PREVENTS.parry).toBeUndefined();
    expect(getGuideConstantReferences("combat-tags")[0]?.rows.flat()).not.toContain(
      "increaseregeneration",
    );
  });
});
