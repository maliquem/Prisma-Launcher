// Funções puras de cor: sRGB ↔ OKLab ↔ OKLCH (fórmulas de Björn Ottosson) e contraste WCAG 2.

export interface Oklch {
  l: number;
  c: number;
  h: number;
}

export type NeutralTone = "neutral" | "warm" | "cool";

const HEX_RE = /^#?([0-9a-f]{6})$/i;

export function isHex(v: unknown): v is string {
  return typeof v === "string" && HEX_RE.test(v.trim());
}

/** Paleta tirada da arte: de 1 a 3 cores, todas em hex. As que faltam vêm da paleta da usuária. */
export function isGamePalette(v: readonly unknown[] | null | undefined): v is readonly string[] {
  return !!v && v.length >= 1 && v.length <= 3 && v.every(isHex);
}

function parseHex(hex: string): [number, number, number] {
  const m = HEX_RE.exec(hex.trim());
  if (!m) throw new Error(`cor inválida: ${hex}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(r: number, g: number, b: number): string {
  const p = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${p(r)}${p(g)}${p(b)}`;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

function linearToOklab(r: number, g: number, b: number): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToLinear(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function toOklch(hex: string): Oklch {
  const [r, g, b] = parseHex(hex).map((v) => toLinear(v / 255));
  const [L, a, bb] = linearToOklab(r, g, b);
  const c = Math.hypot(a, bb);
  let h = (Math.atan2(bb, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: L, c, h: c < 1e-4 ? 0 : h };
}

const EPS = 1e-6;

function linearFor(l: number, c: number, h: number): [number, number, number] {
  const rad = (h * Math.PI) / 180;
  return oklabToLinear(l, c * Math.cos(rad), c * Math.sin(rad));
}

const inGamut = (rgb: [number, number, number]) => rgb.every((v) => v >= -EPS && v <= 1 + EPS);

/**
 * OKLCH → `#rrggbb`. Se o croma não cabe no gamut sRGB para essa claridade, reduz só o croma,
 * o mínimo necessário, mantendo claridade e matiz.
 */
export function fromOklch(l: number, c: number, h: number): string {
  const L = Math.max(0, Math.min(1, l));
  let C = Math.max(0, c);
  let rgb = linearFor(L, C, h);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(linearFor(L, mid, h))) lo = mid;
      else hi = mid;
    }
    C = lo;
    rgb = linearFor(L, C, h);
  }
  return toHex(fromLinear(rgb[0]), fromLinear(rgb[1]), fromLinear(rgb[2]));
}

/** Luminância relativa WCAG 2. */
function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((v) => toLinear(v / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste WCAG 2, de 1 a 21. */
export function contrast(hexA: string, hexB: string): number {
  const a = luminance(hexA);
  const b = luminance(hexB);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * Ajusta só a claridade (matiz e croma mantidos; croma só cai se o gamut obrigar) até o contraste
 * contra `bg` chegar a `min`. Cor que já passa volta igual, sem normalização.
 */
export function ensureContrast(hex: string, bg: string, min = 3): string {
  if (contrast(hex, bg) >= min) return hex;
  const { l, c, h } = toOklch(hex);
  const lightenFirst = luminance(bg) < 0.18;
  for (const target of lightenFirst ? [1, 0] : [0, 1]) {
    if (contrast(fromOklch(target, c, h), bg) < min) continue;
    // `ok` sempre passa; `bad` ainda não. Busca o menor deslocamento.
    let ok = target;
    let bad = l;
    for (let i = 0; i < 30; i++) {
      const mid = (ok + bad) / 2;
      if (contrast(fromOklch(mid, c, h), bg) >= min) ok = mid;
      else bad = mid;
    }
    return fromOklch(ok, c, h);
  }
  return fromOklch(contrast("#ffffff", bg) >= contrast("#000000", bg) ? 1 : 0, 0, 0);
}

/** `#000000` ou `#ffffff`, o que der mais contraste sobre `hex`. */
export function textOn(hex: string): string {
  return contrast(hex, "#000000") >= contrast(hex, "#ffffff") ? "#000000" : "#ffffff";
}

const TONE_HUE: Record<NeutralTone, number | null> = { neutral: null, warm: 70, cool: 245 };

/** Desloca só o matiz de um neutro para quente ou frio; claridade e croma ficam. */
export function shiftNeutral(hex: string, tone: NeutralTone): string {
  const hue = TONE_HUE[tone];
  if (hue === null) return hex;
  const { l, c } = toOklch(hex);
  return fromOklch(l, c, hue);
}
