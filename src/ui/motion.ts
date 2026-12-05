// Os mesmos valores dos tokens de tokens.css, em segundos, para `motion/react`.
export const DUR = {
  stagger: 0.04,
  micro: 0.08,
  quick: 0.15,
  fast: 0.25,
  medium: 0.35,
  slow: 0.4,
  verySlow: 0.5,
  exit: 0.16,
  enter: 0.28,
  glide: 0.3,
  step: 0.014,
} as const;

export const EASE_SMOOTH = [0.22, 1, 0.36, 1] as const;
export const EASE_CSS_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
export const EASE_CSS_IN = "cubic-bezier(0.64, 0, 0.78, 0)";
export const EASE_BOUNCE = [0.34, 1.36, 0.64, 1] as const;
export const EASE_LINEAR = "linear" as const;

/** Teto de passos da entrada escalonada (`min(i, STAGGER_MAX) × DUR.step`). */
export const STAGGER_MAX = 10;

/** Transição Focus Zoom (Grade ↔ página do jogo) em velocidade 0.35×. */
export const ZOOM_SWAP = {
  exitGrid: 0.456,
  enterPage: 0.741,
  exitPage: 0.485,
  enterGrid: 0.684,
  enterDelay: 0.114,
  gridScale: 1.03,
  pageScale: 0.95,
} as const;
