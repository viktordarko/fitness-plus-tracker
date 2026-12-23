import { describe, expect, it } from "vitest";
import { modalityBandColor, modalityFamily, modalityStyle, slugFromModalityName } from "@/lib/modality";
import { WEEKLY_TABLES } from "@/lib/sync/config";

describe("modalityFamily", () => {
  // Every slug in public.modalities.
  it.each([
    ["strength", "strength"],
    ["core", "strength"],
    ["hiit", "intensity"],
    ["yoga", "mind"],
    ["pilates", "mind"],
    ["dance", "intensity"],
    ["kickboxing", "intensity"],
    ["cycling", "endurance"],
    ["treadmill", "endurance"],
    ["rowing", "endurance"],
    ["mindful-cooldown", "mind"],
    ["meditation", "mind"],
    ["time-to-walk", "endurance"],
    ["time-to-run", "endurance"],
  ] as const)("maps %s to %s", (slug, family) => {
    expect(modalityFamily(slug)).toBe(family);
  });

  it("takes every synced modality's family from the sync config", () => {
    const modalities = Object.values(WEEKLY_TABLES);
    expect(modalities.length).toBeGreaterThan(0);
    for (const m of modalities) expect(modalityFamily(m.slug)).toBe(m.family);
  });

  it("tolerates case and surrounding space", () => {
    expect(modalityFamily(" HIIT ")).toBe("intensity");
  });

  it.each([null, undefined, "", "boxing", "Time to Walk", "constructor", "__proto__", "toString"])(
    "returns null for %j",
    (slug) => {
      expect(modalityFamily(slug)).toBeNull();
    },
  );
});

describe("modalityBandColor", () => {
  it("uses the family ink", () => {
    expect(modalityBandColor("rowing")).toBe("var(--mod-endurance)");
    expect(modalityBandColor("core")).toBe("var(--mod-strength)");
    expect(modalityBandColor("dance")).toBe("var(--mod-intensity)");
    expect(modalityBandColor("meditation")).toBe("var(--mod-mind)");
  });

  it("falls back to the neutral band", () => {
    expect(modalityBandColor("unknown")).toBe("var(--toggle)");
    expect(modalityBandColor(null)).toBe("var(--toggle)");
  });
});

describe("modalityStyle", () => {
  it("sets --mod", () => {
    expect(modalityStyle("yoga")).toEqual({ "--mod": "var(--mod-mind)" });
    expect(modalityStyle(undefined)).toEqual({ "--mod": "var(--toggle)" });
  });
});

describe("slugFromModalityName", () => {
  // Every name in public.modalities.
  it.each([
    ["Strength", "strength"],
    ["Core", "core"],
    ["HIIT", "hiit"],
    ["Yoga", "yoga"],
    ["Pilates", "pilates"],
    ["Dance", "dance"],
    ["Kickboxing", "kickboxing"],
    ["Cycling", "cycling"],
    ["Treadmill", "treadmill"],
    ["Rowing", "rowing"],
    ["Mindful Cooldown", "mindful-cooldown"],
    ["Meditation", "meditation"],
    ["Time to Walk", "time-to-walk"],
    ["Time to Run", "time-to-run"],
  ])("maps %s to a known slug", (name, slug) => {
    expect(slugFromModalityName(name)).toBe(slug);
    expect(modalityFamily(slugFromModalityName(name))).not.toBeNull();
  });

  it("matches the configured slug for every synced modality name", () => {
    for (const m of Object.values(WEEKLY_TABLES)) expect(slugFromModalityName(m.name)).toBe(m.slug);
  });

  it("returns null for nothing", () => {
    expect(slugFromModalityName(null)).toBeNull();
    expect(slugFromModalityName("  ")).toBeNull();
  });
});
