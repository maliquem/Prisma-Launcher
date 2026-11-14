export const MIN_COVER = 120;
export const GAP_X = 20;
export const GAP_Y = 28;
/** Margem lateral da grade, igual à da barra superior. */
export const PAD = 40;
/** Altura sob a capa: nome (uma linha) e horas. */
export const INFO_H = 44;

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
  const cols = Math.max(1, Math.floor((w + GAP_X) / (MIN_COVER + GAP_X)));
  const cardW = Math.floor((w - GAP_X * (cols - 1)) / cols);
  const coverH = Math.round((cardW * 3) / 2);
  return { cols, cardW, coverH, rowH: coverH + INFO_H + GAP_Y };
}
