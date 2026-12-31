export const DARK_APPEARANCE = Object.freeze({
  theme: "dark",
  accent: "#8fb4ff",
  background: "#0b0c0e",
  surface: "#141518",
});

export const LIGHT_APPEARANCE = Object.freeze({
  theme: "light",
  accent: "#254ed8",
  background: "#f7f7f8",
  surface: "#ffffff",
});

export const DEFAULT_APPEARANCE = Object.freeze({
  ...DARK_APPEARANCE,
  font: "system",
});

// Previous default tokens replaced during the neutral-cinema redesign.
const LEGACY_DARK_DEFAULTS = Object.freeze({
  accent: "#c7f36b",
  background: "#10120f",
  surface: "#1a1d19",
});

const LEGACY_LIGHT_DEFAULTS = Object.freeze({
  accent: "#42634b",
  background: "#f5f4f0",
  surface: "#ffffff",
});

export function isValidHexColor(color) {
  return typeof color === "string" && /^#[\da-f]{6}$/i.test(color);
}

function normalizeHex(color) {
  return isValidHexColor(color) ? color.toLowerCase() : "";
}

function hexToRgb(hex) {
  const clean = normalizeHex(hex);
  if (!clean) return [0, 0, 0];
  return [
    parseInt(clean.slice(1, 3), 16),
    parseInt(clean.slice(3, 5), 16),
    parseInt(clean.slice(5, 7), 16),
  ];
}

function rgbToHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((channel) => channel.toString(16).padStart(2, "0"))
      .join("")
  );
}

export function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foregroundHex, backgroundHex) {
  const l1 = relativeLuminance(foregroundHex);
  const l2 = relativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickReadableInk(bgHex, darkInk = "#0c1424", lightInk = "#ffffff") {
  return contrastRatio(darkInk, bgHex) >= contrastRatio(lightInk, bgHex) ? darkInk : lightInk;
}

export function mixHex(hexA, hexB, weightB) {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, weightB));
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

export function migrateLegacyAppearance(raw) {
  if (!raw || typeof raw !== "object") return {};
  const next = { ...raw };
  const theme = next.theme === "light" ? "light" : "dark";
  const legacy = theme === "light" ? LEGACY_LIGHT_DEFAULTS : LEGACY_DARK_DEFAULTS;
  const target = theme === "light" ? LIGHT_APPEARANCE : DARK_APPEARANCE;

  const accent = normalizeHex(next.accent);
  const background = normalizeHex(next.background);
  const surface = normalizeHex(next.surface);

  const isLegacyExactDefault =
    accent === legacy.accent &&
    background === legacy.background &&
    surface === legacy.surface;

  if (isLegacyExactDefault) {
    next.accent = target.accent;
    next.background = target.background;
    next.surface = target.surface;
    return next;
  }

  // Upgrade untouched legacy olive-tinted base surfaces even if the user kept a custom accent.
  if (background === legacy.background) next.background = target.background;
  if (surface === legacy.surface) next.surface = target.surface;
  if (accent === legacy.accent) next.accent = target.accent;

  return next;
}

export function migrateLegacyAccentHistory(stored) {
  if (!Array.isArray(stored)) return [DARK_APPEARANCE.accent];
  const valid = stored
    .filter((color) => isValidHexColor(color))
    .map((color) => color.toLowerCase());
  if (valid.length === 1 && valid[0] === LEGACY_DARK_DEFAULTS.accent) {
    return [DARK_APPEARANCE.accent];
  }
  const unique = [...new Set(valid)].slice(0, 5);
  return unique.length ? unique : [DARK_APPEARANCE.accent];
}

export function computeSurfaceTokens(appearance) {
  const safeBg = isValidHexColor(appearance?.background) ? appearance.background : DARK_APPEARANCE.background;
  const safeSurface = isValidHexColor(appearance?.surface) ? appearance.surface : DARK_APPEARANCE.surface;
  const safeAccent = isValidHexColor(appearance?.accent) ? appearance.accent : DARK_APPEARANCE.accent;
  const isLightSurface = relativeLuminance(safeBg) > 0.45;
  const isLightCard = relativeLuminance(safeSurface) > 0.45;

  const readable = (bg, preferred) => contrastRatio(preferred, bg) >= 4.5
    ? preferred : pickReadableInk(bg, "#000000", "#ffffff");
  const raised = isLightCard ? mixHex(safeSurface, "#111318", 0.055) : mixHex(safeSurface, "#ffffff", 0.06);
  return {
    ink: readable(safeBg, isLightSurface ? "#111318" : "#f4f4f6"),
    muted: readable(safeBg, isLightSurface ? "#59606e" : "#9ca0ab"),
    panelInk: readable(safeSurface, isLightCard ? "#111318" : "#f4f4f6"),
    panelMuted: readable(safeSurface, isLightCard ? "#59606e" : "#9ca0ab"),
    raisedInk: readable(raised, isLightCard ? "#111318" : "#f4f4f6"),
    raisedMuted: readable(raised, isLightCard ? "#59606e" : "#9ca0ab"),
    line: isLightSurface ? "rgba(17, 19, 24, 0.11)" : "rgba(255, 255, 255, 0.10)",
    lineStrong: isLightSurface ? "rgba(17, 19, 24, 0.20)" : "rgba(255, 255, 255, 0.18)",
    raised,
    rating: isLightSurface ? "#9a6700" : "#e5b84b",
    accentInk: readable(safeAccent, pickReadableInk(safeAccent, "#0c1424", "#ffffff")),
    isLightSurface,
  };
}
