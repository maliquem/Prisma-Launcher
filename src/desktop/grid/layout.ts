export const MIN_COVER = 120;
/** Faixa do controle de tamanho das capas (largura mínima de cada capa, em px). */
export const COVER_SIZES = { min: 100, max: 260, step: 10 } as const;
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

/** Colunas pela largura útil, com capa de pelo menos `minCover` px; capa 2:3. */
export function gridLayout(contentWidth: number, minCover = MIN_COVER): GridLayout {
  const w = Math.max(contentWidth, minCover);
  const cols = Math.max(1, Math.floor((w + GAP_X) / (minCover + GAP_X)));
  const cardW = Math.floor((w - GAP_X * (cols - 1)) / cols);
  const coverH = Math.round((cardW * 3) / 2);
  return { cols, cardW, coverH, rowH: coverH + INFO_H + GAP_Y };
}
