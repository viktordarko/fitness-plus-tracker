import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MODALITY_ICON_SLUGS, ModalityIcon, modalityIconKey, type ModalityIconProps } from "@/components/modality-icon";
import { WEEKLY_TABLES } from "@/lib/sync/config";

const SYNCED = Object.values(WEEKLY_TABLES).map((m) => m.slug);

function render(slug: string | null | undefined, props: Partial<ModalityIconProps> = {}) {
  return renderToStaticMarkup(createElement(ModalityIcon, { slug, ...props }));
}

function root(markup: string): string {
  return markup.match(/^<svg[^>]*>/)?.[0] ?? "";
}

function drawing(markup: string): string {
  return markup.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
}

function elements(slug: string): { tag: string; attrs: Record<string, string> }[] {
  return [...drawing(render(slug)).matchAll(/<(\w+)([^>]*)\/?>/g)].map(([, tag = "", attrs = ""]) => ({
    tag,
    attrs: Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])),
  }));
}

const ARITY: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Absolute anchors and control points. An arc gives only its end point, so its bulge goes unchecked. */
function pathPoints(d: string): [number, number][] {
  const tokens = d.match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)/gi) ?? [];
  const points: [number, number][] = [];
  let [x, y, startX, startY, command] = [0, 0, 0, 0, "M"];
  for (let i = 0; i < tokens.length;) {
    const token = tokens[i];
    if (token !== undefined && /[a-z]/i.test(token)) {
      command = token;
      i++;
    }
    const op = command.toLowerCase();
    const relative = command === op;
    if (op === "z") {
      [x, y] = [startX, startY];
      continue;
    }
    const arity = ARITY[op];
    if (arity === undefined) throw new Error(`Unknown path command "${command}" in "${d}"`);
    const args = tokens.slice(i, i + arity).map(Number);
    i += arity;
    // A path that ends mid-command gives NaN, which fails the bounds check.
    const arg = (k: number) => args[k] ?? Number.NaN;
    if (op === "h") x = relative ? x + arg(0) : arg(0);
    else if (op === "v") y = relative ? y + arg(0) : arg(0);
    else {
      const [baseX, baseY] = relative ? [x, y] : [0, 0];
      // An arc's end point is its last two arguments.
      for (let k = op === "a" ? 5 : 0; k < arity; k += 2) {
        [x, y] = [baseX + arg(k), baseY + arg(k + 1)];
        points.push([x, y]);
      }
    }
    if (op === "h" || op === "v") points.push([x, y]);
    if (op === "m") {
      [startX, startY] = [x, y];
      command = relative ? "l" : "L"; // further pairs after a moveto are linetos
    }
  }
  return points;
}

function bounds({ tag, attrs }: { tag: string; attrs: Record<string, string> }): [number, number][] {
  const n = (name: string) => Number(attrs[name]);
  switch (tag) {
    case "path":
      return pathPoints(attrs.d ?? "");
    case "polyline":
      return pathPoints(`M${attrs.points ?? ""}`);
    case "line":
      return [
        [n("x1"), n("y1")],
        [n("x2"), n("y2")],
      ];
    case "circle":
      return [
        [n("cx") - n("r"), n("cy") - n("r")],
        [n("cx") + n("r"), n("cy") + n("r")],
      ];
    case "ellipse":
      return [
        [n("cx") - n("rx"), n("cy") - n("ry")],
        [n("cx") + n("rx"), n("cy") + n("ry")],
      ];
    case "rect":
      return [
        [n("x"), n("y")],
        [n("x") + n("width"), n("y") + n("height")],
      ];
    default:
      return [];
  }
}

const FALLBACK = drawing(render(null));

describe("ModalityIcon", () => {
  it.each(SYNCED)("has its own drawing for %s", (slug) => {
    expect(MODALITY_ICON_SLUGS).toContain(slug);
    expect(modalityIconKey(slug)).toBe(slug);
    const markup = render(slug);
    expect(root(markup)).toContain(`data-modality="${slug}"`);
    expect(drawing(markup)).not.toBe(FALLBACK);
  });

  it("draws every synced modality differently, and nothing else", () => {
    expect([...MODALITY_ICON_SLUGS].sort()).toEqual([...SYNCED].sort());
    expect(new Set(SYNCED.map((slug) => drawing(render(slug)))).size).toBe(SYNCED.length);
  });

  it("tolerates case and surrounding space", () => {
    expect(modalityIconKey(" HIIT ")).toBe("hiit");
    expect(drawing(render("Time-To-Walk"))).toBe(drawing(render("time-to-walk")));
  });

  it.each([null, undefined, "", "  ", "boxing", "Time to Walk", "fallback", "constructor", "__proto__", "toString"])(
    "draws the fallback for %j",
    (slug) => {
      expect(modalityIconKey(slug)).toBe("fallback");
      const markup = render(slug);
      expect(root(markup)).toContain('data-modality="fallback"');
      expect(drawing(markup)).toBe(FALLBACK);
    },
  );

  it("is a decorative currentColor outline, 16px unless the class sizes it", () => {
    const svg = root(render("yoga"));
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).not.toContain("role=");
    expect(svg).toContain('viewBox="0 0 24 24"');
    expect(svg).toContain('fill="none"');
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('stroke-width="1.75"');
    expect(svg).toContain('stroke-linecap="round"');
    expect(svg).toContain('stroke-linejoin="round"');
    expect(svg).toContain('class="size-4 shrink-0"');
    // Forced colors must be able to replace currentColor.
    expect(svg).not.toContain("forced-color-adjust");

    const sized = root(render("yoga", { className: "size-[1.15em] text-(--mod)" }));
    expect(sized).toContain('class="shrink-0 size-[1.15em] text-(--mod)"');
  });

  it("is an image with a name when labelled", () => {
    const svg = root(render("rowing", { "aria-label": "Rowing" }));
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Rowing"');
    expect(svg).not.toContain("aria-hidden");
  });

  // The drawing rules in components/modality-icon.tsx.
  it.each([...SYNCED, "fallback"])("draws %s with plain stroked elements on the half-unit grid", (slug) => {
    const parts = elements(slug);
    expect(parts.length).toBeGreaterThan(0);
    for (const { tag, attrs } of parts) {
      expect(["path", "circle", "rect", "ellipse"]).toContain(tag);
      for (const [name, value] of Object.entries(attrs)) {
        // Geometry only, so every drawing paints the same way.
        expect([
          "d",
          "cx",
          "cy",
          "r",
          "rx",
          "ry",
          "x",
          "y",
          "width",
          "height",
          "x1",
          "y1",
          "x2",
          "y2",
          "points",
        ]).toContain(name);
        for (const n of value.match(/-?\d*\.?\d+/g) ?? []) {
          expect(Number.isInteger(Number(n) * 2), `${slug}: ${name}="${value}" has ${n}`).toBe(true);
        }
      }
    }
  });

  it.each([...SYNCED, "fallback"])("keeps %s inside the 2.5-21.5 live area", (slug) => {
    for (const part of elements(slug)) {
      for (const [x, y] of bounds(part)) {
        expect(Math.min(x, y), `${slug}: a ${part.tag} reaches ${x},${y}`).toBeGreaterThanOrEqual(2.5);
        expect(Math.max(x, y), `${slug}: a ${part.tag} reaches ${x},${y}`).toBeLessThanOrEqual(21.5);
      }
    }
  });
});
