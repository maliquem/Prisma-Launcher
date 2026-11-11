export const MIN_COVER = 120;
export const GAP = 14;
export const PAD = 16;
/** Altura sob a capa: nome (uma linha) e horas. */
export const INFO_H = 40;

export interface GridLayout {
  cols: number;
  cardW: number;
  coverH: number;
  /** Altura da linha, já com o espaço até a linha de baixo. */
  rowH: number;
}

/** Colunas pela largura útil, com capa de pelo menos 120 px; capa 2:3. */
export function gridLayout(contentWidth: number): GridLayout {
  const w = Math.max(contentWidth, MIN_COVER);
  const cols = Math.max(1, Math.floor((w + GAP) / (MIN_COVER + GAP)));
  const cardW = Math.floor((w - GAP * (cols - 1)) / cols);
  const coverH = Math.round((cardW * 3) / 2);
  return { cols, cardW, coverH, rowH: coverH + INFO_H + GAP };
}
