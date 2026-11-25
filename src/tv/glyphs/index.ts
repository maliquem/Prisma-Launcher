import type { PadKind } from "../input/pad";

/**
 * Ícones de botão por controle. shortcut: desenhados aqui (letra ou forma do PlayStation), no
 * lugar dos SVGs do Kenney Input Prompts (CC0) que a spec pede; trocar quando o pacote for
 * baixado, mantendo esta tabela como único ponto de troca.
 */
export type GlyphAction = "confirm" | "back" | "filters" | "details" | "menu" | "view" | "lb" | "rb" | "lt" | "rt";

export interface GlyphDef {
  /** Nome falado (aria-label) e texto, quando não há forma. */
  label: string;
  /** Caminho SVG em viewBox 0 0 20 20, traço. */
  path?: string;
  /** Cor do botão (o Xbox e o PlayStation colorem as faces). */
  color?: string;
  /** Ombro ou menu: pílula em vez de círculo. */
  wide?: boolean;
}

const MENU = "M5 6h10M5 10h10M5 14h10";
const VIEW = "M4 5h8v6H4zM8 9h8v6H8z";

export const GLYPHS: Record<PadKind, Record<GlyphAction, GlyphDef>> = {
  xbox: {
    confirm: { label: "A", color: "#7ac74f" },
    back: { label: "B", color: "#ff5a4f" },
    details: { label: "X", color: "#4aa3ff" },
    filters: { label: "Y", color: "#ffc83d" },
    menu: { label: "Menu", path: MENU },
    view: { label: "View", path: VIEW },
    lb: { label: "LB", wide: true },
    rb: { label: "RB", wide: true },
    lt: { label: "LT", wide: true },
    rt: { label: "RT", wide: true },
  },
  ps: {
    confirm: { label: "✕", path: "M5 5l10 10M15 5 5 15", color: "#8fb4ff" },
    back: { label: "○", path: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0z", color: "#ff7a7a" },
    details: { label: "□", path: "M4.5 4.5h11v11h-11z", color: "#f08ad8" },
    filters: { label: "△", path: "M10 4 16.5 15h-13z", color: "#4fd1a5" },
    menu: { label: "Options", path: MENU, wide: true },
    view: { label: "Share", wide: true },
    lb: { label: "L1", wide: true },
    rb: { label: "R1", wide: true },
    lt: { label: "L2", wide: true },
    rt: { label: "R2", wide: true },
  },
  nin: {
    // Confirmar é o A (leste) e voltar o B (sul); os de cima e da esquerda mantêm a posição.
    confirm: { label: "A" },
    back: { label: "B" },
    details: { label: "Y" },
    filters: { label: "X" },
    menu: { label: "+", path: "M10 4v12M4 10h12" },
    view: { label: "−", path: "M4 10h12" },
    lb: { label: "L", wide: true },
    rb: { label: "R", wide: true },
    lt: { label: "ZL", wide: true },
    rt: { label: "ZR", wide: true },
  },
};

export const PAD_NAMES: Record<PadKind, string> = { xbox: "Xbox", ps: "PlayStation", nin: "Nintendo" };

/** Ícones dos botões: "auto" (ausente) segue o último controle usado. */
export const GLYPHS_KEY = "tv.glyphs";
export const GLYPH_PREFS = ["auto", "xbox", "playstation"] as const;

/** Que desenho mostrar: o escolhido nas Configurações ou, no automático, o do controle `last`. */
export function glyphKind(pref: string, last: PadKind): PadKind {
  return pref === "xbox" ? "xbox" : pref === "playstation" ? "ps" : last;
}

/** Nomes dos botões para textos corridos; `guide` é o nome do Guia no idioma (Xbox). */
export function buttonNames(kind: PadKind, guide: string) {
  const g = GLYPHS[kind];
  return {
    a: g.confirm.label,
    b: g.back.label,
    lb: g.lb.label,
    rb: g.rb.label,
    guide: kind === "ps" ? "PS" : kind === "nin" ? "HOME" : guide,
  };
}
