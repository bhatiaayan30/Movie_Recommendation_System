import assert from "node:assert/strict";
import test from "node:test";
import {
  DARK_APPEARANCE,
  LIGHT_APPEARANCE,
  computeSurfaceTokens,
  contrastRatio,
  migrateLegacyAccentHistory,
  migrateLegacyAppearance,
  pickReadableInk,
} from "../src/utils/appearance.js";

test("migrateLegacyAppearance upgrades untouched dark and light olive defaults", () => {
  assert.deepEqual(
    migrateLegacyAppearance({
      theme: "dark",
      accent: "#c7f36b",
      background: "#10120f",
      surface: "#1a1d19",
      font: "system",
    }),
    {
      theme: "dark",
      accent: DARK_APPEARANCE.accent,
      background: DARK_APPEARANCE.background,
      surface: DARK_APPEARANCE.surface,
      font: "system",
    },
  );

  assert.deepEqual(
    migrateLegacyAppearance({
      theme: "light",
      accent: "#42634b",
      background: "#f5f4f0",
      surface: "#ffffff",
      font: "inter",
    }),
    {
      theme: "light",
      accent: LIGHT_APPEARANCE.accent,
      background: LIGHT_APPEARANCE.background,
      surface: LIGHT_APPEARANCE.surface,
      font: "inter",
    },
  );
});

test("migrateLegacyAppearance preserves custom user-picked colors while upgrading untouched legacy surfaces", () => {
  const customAccent = migrateLegacyAppearance({
    theme: "dark",
    accent: "#e11d48",
    background: "#10120f",
    surface: "#1a1d19",
    font: "manrope",
  });
  assert.equal(customAccent.accent, "#e11d48");
  assert.equal(customAccent.background, DARK_APPEARANCE.background);
  assert.equal(customAccent.surface, DARK_APPEARANCE.surface);
  assert.equal(customAccent.font, "manrope");

  const fullyCustom = migrateLegacyAppearance({
    theme: "dark",
    accent: "#f97316",
    background: "#090a12",
    surface: "#131526",
    font: "space",
  });
  assert.deepEqual(fullyCustom, {
    theme: "dark",
    accent: "#f97316",
    background: "#090a12",
    surface: "#131526",
    font: "space",
  });
});

test("migrateLegacyAccentHistory upgrades untouched lime default and preserves user palettes", () => {
  assert.deepEqual(migrateLegacyAccentHistory(["#c7f36b"]), [DARK_APPEARANCE.accent]);
  assert.deepEqual(migrateLegacyAccentHistory(["#ff00aa", "#c7f36b"]), ["#ff00aa", "#c7f36b"]);
  assert.deepEqual(migrateLegacyAccentHistory([]), [DARK_APPEARANCE.accent]);
  assert.deepEqual(migrateLegacyAccentHistory(["bad"]), [DARK_APPEARANCE.accent]);
});

test("core Dark Cinema and Light Studio token pairs meet WCAG 2.2 AA contrast (>= 4.5:1)", () => {
  const darkTokens = computeSurfaceTokens(DARK_APPEARANCE);
  assert.ok(contrastRatio(darkTokens.ink, DARK_APPEARANCE.background) >= 4.5);
  assert.ok(contrastRatio(darkTokens.ink, DARK_APPEARANCE.surface) >= 4.5);
  assert.ok(contrastRatio(darkTokens.muted, DARK_APPEARANCE.background) >= 4.5);
  assert.ok(contrastRatio(darkTokens.muted, DARK_APPEARANCE.surface) >= 4.5);
  assert.ok(contrastRatio(darkTokens.muted, darkTokens.raised) >= 4.5);
  assert.ok(contrastRatio(DARK_APPEARANCE.accent, DARK_APPEARANCE.background) >= 4.5);
  assert.ok(contrastRatio(DARK_APPEARANCE.accent, DARK_APPEARANCE.surface) >= 4.5);
  assert.ok(contrastRatio(darkTokens.accentInk, DARK_APPEARANCE.accent) >= 4.5);
  assert.ok(contrastRatio(darkTokens.rating, DARK_APPEARANCE.background) >= 4.5);
  assert.ok(contrastRatio("#f27474", DARK_APPEARANCE.surface) >= 4.5);

  const lightTokens = computeSurfaceTokens(LIGHT_APPEARANCE);
  assert.ok(contrastRatio(lightTokens.ink, LIGHT_APPEARANCE.background) >= 4.5);
  assert.ok(contrastRatio(lightTokens.ink, LIGHT_APPEARANCE.surface) >= 4.5);
  assert.ok(contrastRatio(lightTokens.muted, LIGHT_APPEARANCE.background) >= 4.5);
  assert.ok(contrastRatio(lightTokens.muted, LIGHT_APPEARANCE.surface) >= 4.5);
  assert.ok(contrastRatio(lightTokens.muted, lightTokens.raised) >= 4.5);
  assert.ok(contrastRatio(LIGHT_APPEARANCE.accent, LIGHT_APPEARANCE.background) >= 4.5);
  assert.ok(contrastRatio(LIGHT_APPEARANCE.accent, LIGHT_APPEARANCE.surface) >= 4.5);
  assert.ok(contrastRatio(lightTokens.accentInk, LIGHT_APPEARANCE.accent) >= 4.5);
  assert.ok(contrastRatio(lightTokens.rating, LIGHT_APPEARANCE.surface) >= 4.5);
  assert.ok(contrastRatio("#c62828", LIGHT_APPEARANCE.surface) >= 4.5);
});

test("computeSurfaceTokens adapts ink polarity based on custom background luminance", () => {
  assert.equal(pickReadableInk("#8fb4ff"), "#0c1424");
  assert.equal(pickReadableInk("#254ed8"), "#ffffff");
  const lightCustomInDarkMode = computeSurfaceTokens({
    theme: "dark",
    accent: "#254ed8",
    background: "#f8f9fa",
    surface: "#ffffff",
  });
  assert.equal(lightCustomInDarkMode.isLightSurface, true);
  assert.equal(lightCustomInDarkMode.ink, "#111318");
});
