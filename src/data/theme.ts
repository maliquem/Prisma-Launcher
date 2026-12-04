import { createElement, useEffect, useMemo, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { gemVars } from "../ui/gem";
import { ensureContrast, isGamePalette, isHex, shiftNeutral, textOn, type NeutralTone } from "./color";
import { useSetting } from "./queries";

export const PALETTE_KEY = "ui.palette";
export const PRIMARY_KEY = "ui.primary";
export const SECONDARY_KEY = "ui.secondary";
export const TERTIARY_KEY = "ui.tertiary";
export const NEUTRAL_TONE_KEY = "ui.neutral_tone";
/** `mine` (as cores da usuária) ou `game` (a paleta do jogo dentro da página). */
export const COLOR_MODE_KEY = "ui.color_mode";
/** "true": a lista do Detalhe e a barra de cima também usam a cor do jogo. */
export const COLOR_CHROME_KEY = "ui.color_chrome";

/** Valor de `ui.palette` para as três cores escolhidas pela usuária. */
export const CUSTOM_PALETTE = "custom";

export interface Preset {
  id: string;
  primary: string;
  secondary: string;
  tertiary: string;
}

/**
 * A primeira é o padrão da spec (pensado para o escuro: no claro o ajuste de contraste escurece as três) e
 * tem a Gema de seis cores como ícone. As outras seis são as cores da Gema, cada uma com o ícone na sua cor
 * (src-tauri/src/tray.rs): a primária no matiz da Gema e as outras duas a ±45° em OKLCH, todas com
 * luminância perto de 0,2 para passar em 3:1 nos dois fundos sem ajuste.
 */
export const PRESETS: readonly Preset[] = [
  { id: "prisma", primary: "#ff5a1f", secondary: "#2fb8a6", tertiary: "#f2c14e" },
  { id: "vermelho", primary: "#e23d4e", secondary: "#c445af", tertiary: "#b76d00" },
  { id: "laranja", primary: "#bf6308", secondary: "#dc3865", tertiary: "#8f7f0c" },
  { id: "amarelo", primary: "#9d7501", secondary: "#d44a04", tertiary: "#5b8c06" },
  { id: "verde", primary: "#0a8f28", secondary: "#897900", tertiary: "#048e88" },
  { id: "azul", primary: "#0e84b7", secondary: "#0c8781", tertiary: "#716df6" },
  { id: "roxo", primary: "#975de6", secondary: "#0277e6", tertiary: "#d446a1" },
];

export const DEFAULT_PRESET = PRESETS[0];

/** Paletas antigas (até 2026-11-28) e a cor da Gema que ficou no lugar delas; tray.rs tem o mesmo mapa. */
const LEGACY_PALETTES: Record<string, string> = { violeta: "roxo", lagoa: "azul", floresta: "verde" };

/** Id gravado em `ui.palette` → id de `PRESETS` (ou `custom`); desconhecido vira o padrão. */
export function paletteId(v: string | null | undefined): string {
  const id = LEGACY_PALETTES[v ?? ""] ?? v;
  return id === CUSTOM_PALETTE || PRESETS.some((p) => p.id === id) ? (id as string) : DEFAULT_PRESET.id;
}

export const NEUTRAL_TONES: readonly NeutralTone[] = ["neutral", "warm", "cool"];

interface Neutrals {
  bg: string;
  surface: string;
  surface2: string;
  line: string;
  text: string;
  /** Texto secundário: entre o texto e o apagado. */
  text2: string;
  textDim: string;
}

export const DARK_NEUTRALS: Neutrals = {
  bg: "#0c131b",
  surface: "#121b25",
  surface2: "#16202b",
  line: "#1c2733",
  text: "#e6eaf0",
  text2: "#aeb8c5",
  textDim: "#748194",
};

export const LIGHT_NEUTRALS: Neutrals = {
  bg: "#f1f3f6",
  surface: "#ffffff",
  surface2: "#e6eaf0",
  line: "#d5dbe3",
  text: "#0f1720",
  text2: "#3d4856",
  textDim: "#66717f",
};

/** Valores brutos de `settings`, indexados pela chave (`ui.theme` etc.). */
export type ThemeSettings = Partial<Record<string, string | null | undefined>>;

export type ThemeVars = Record<string, string>;

function isMode(v: unknown): v is "system" | "light" | "dark" {
  return v === "system" || v === "light" || v === "dark";
}

function isTone(v: unknown): v is NeutralTone {
  return v === "neutral" || v === "warm" || v === "cool";
}

function pickHex(v: unknown, fallback: string): string {
  return isHex(v) ? normalizeHex(v) : fallback;
}

function normalizeHex(v: string): string {
  const t = v.trim().toLowerCase();
  return t.startsWith("#") ? t : `#${t}`;
}

interface Roles {
  primary: string;
  secondary: string;
  tertiary: string;
}

function userRoles(s: ThemeSettings): Roles {
  const id = paletteId(s[PALETTE_KEY]);
  if (id === CUSTOM_PALETTE) {
    return {
      primary: pickHex(s[PRIMARY_KEY], DEFAULT_PRESET.primary),
      secondary: pickHex(s[SECONDARY_KEY], DEFAULT_PRESET.secondary),
      tertiary: pickHex(s[TERTIARY_KEY], DEFAULT_PRESET.tertiary),
    };
  }
  return PRESETS.find((p) => p.id === id) ?? DEFAULT_PRESET;
}

/** As seis variáveis de papel (cor + texto sobre ela) já ajustadas ao fundo. */
function roleVars(roles: Roles, bg: string): ThemeVars {
  const out: ThemeVars = {};
  for (const role of ["primary", "secondary", "tertiary"] as const) {
    const c = ensureContrast(roles[role], bg);
    out[`--${role}`] = c;
    out[`--on-${role}`] = textOn(c);
  }
  return out;
}

export function isDarkMode(settings: ThemeSettings, systemDark: boolean): boolean {
  const mode = settings["ui.theme"];
  const m = isMode(mode) ? mode : "system";
  return m === "system" ? systemDark : m === "dark";
}

/**
 * Cores da paleta do jogo (1 a 3 hex) por cima das do usuário: o que a arte não tem continua do
 * usuário (com 1 cor, secundária e terciária; com 2, a terciária). Paleta inválida (vazia, mais de
 * 3 cores ou hex ruim) é ignorada.
 */
function withGamePalette(base: Roles, game: readonly string[] | null | undefined): Roles {
  if (!isGamePalette(game)) return base;
  return {
    primary: normalizeHex(game[0]),
    secondary: game[1] ? normalizeHex(game[1]) : base.secondary,
    tertiary: game[2] ? normalizeHex(game[2]) : base.tertiary,
  };
}

/** Variáveis só dos papéis, para o escopo da cor do jogo. */
export function resolveGameVars(
  settings: ThemeSettings,
  systemDark: boolean,
  gamePalette: readonly string[] | null | undefined,
): ThemeVars {
  const n = isDarkMode(settings, systemDark) ? DARK_NEUTRALS : LIGHT_NEUTRALS;
  return roleVars(withGamePalette(userRoles(settings), gamePalette), n.bg);
}

/**
 * Configurações → variáveis de CSS. Valor inválido ou ausente cai no padrão.
 * `ui.theme = system` segue `systemDark`.
 */
export function resolveTheme(
  settings: ThemeSettings,
  systemDark: boolean,
  gamePalette?: readonly string[] | null,
): ThemeVars {
  const dark = isDarkMode(settings, systemDark);
  const base = dark ? DARK_NEUTRALS : LIGHT_NEUTRALS;
  const toneRaw = settings[NEUTRAL_TONE_KEY];
  const tone: NeutralTone = isTone(toneRaw) ? toneRaw : "neutral";
  const n = (hex: string) => shiftNeutral(hex, tone);
  const bg = n(base.bg);
  return {
    "--bg": bg,
    "--surface": n(base.surface),
    "--surface-2": n(base.surface2),
    "--line": n(base.line),
    "--text": n(base.text),
    "--text-2": n(base.text2),
    // Texto apagado com 4,5:1 até sobre --surface-2 (guia 1.8.1); borda de campo e controle com 3:1
    // contra o fundo (WCAG 1.4.11). --line fica para divisórias.
    "--text-dim": ensureContrast(n(base.textDim), n(base.surface2), 4.5),
    "--line-field": ensureContrast(n(base.line), bg, 3),
    ...roleVars(withGamePalette(userRoles(settings), gamePalette), bg),
    ...gemVars(paletteId(settings[PALETTE_KEY])),
  };
}

// ---- React ----

const DARK_QUERY = "(prefers-color-scheme: dark)";

function subscribeDark(cb: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia(DARK_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function snapshotDark(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(DARK_QUERY).matches;
}

/** `prefers-color-scheme: dark`, reagindo a mudanças do sistema. */
export function useSystemDark(): boolean {
  return useSyncExternalStore(subscribeDark, snapshotDark, () => true);
}

/** Lê as chaves de tema do núcleo, mais o modo do sistema. */
export function useThemeInputs(): { settings: ThemeSettings; systemDark: boolean } {
  const theme = useSetting("ui.theme", "").value;
  const palette = useSetting(PALETTE_KEY, "").value;
  const primary = useSetting(PRIMARY_KEY, "").value;
  const secondary = useSetting(SECONDARY_KEY, "").value;
  const tertiary = useSetting(TERTIARY_KEY, "").value;
  const tone = useSetting(NEUTRAL_TONE_KEY, "").value;
  const systemDark = useSystemDark();
  const settings = useMemo<ThemeSettings>(
    () => ({
      "ui.theme": theme,
      [PALETTE_KEY]: palette,
      [PRIMARY_KEY]: primary,
      [SECONDARY_KEY]: secondary,
      [TERTIARY_KEY]: tertiary,
      [NEUTRAL_TONE_KEY]: tone,
    }),
    [theme, palette, primary, secondary, tertiary, tone],
  );
  return useMemo(() => ({ settings, systemDark }), [settings, systemDark]);
}

/** Aplica as variáveis de tema no `:root`. */
export function useThemeVars(): void {
  const { settings, systemDark } = useThemeInputs();
  const key = JSON.stringify(settings);
  useEffect(() => {
    const vars = resolveTheme(settings, systemDark);
    const root = document.documentElement;
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    // `settings` é derivado de `key`.
  }, [key, systemDark]);
}

/**
 * Variáveis de papel da cor do jogo, para aplicar num elemento só (por exemplo a capa
 * selecionada na Grade). `undefined` quando desligado ou sem paleta válida (1 a 3 cores).
 */
export function useGameColorStyle(
  palette: readonly string[] | null | undefined,
  enabled = true,
): CSSProperties | undefined {
  const { settings, systemDark } = useThemeInputs();
  const key = palette?.join("\0") ?? "";
  return useMemo(
    () =>
      enabled && isGamePalette(palette)
        ? (resolveGameVars(settings, systemDark, palette) as CSSProperties)
        : undefined,
    // `palette` é representado por `key` para tolerar arrays recriados a cada render com as mesmas cores.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings, systemDark, key, enabled],
  );
}

/**
 * Aplica as cores da paleta do jogo só dentro dele. Sem paleta (ou `enabled` falso) usa as do
 * usuário, que já vêm do `:root`.
 */
export function GameColorScope({
  palette,
  enabled = true,
  className,
  children,
}: {
  palette: readonly string[] | null | undefined;
  enabled?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const style = useGameColorStyle(palette, enabled);
  return createElement("div", { className: className ?? "game-color-scope", style, "data-game-color": style ? "on" : "off" }, children);
}
