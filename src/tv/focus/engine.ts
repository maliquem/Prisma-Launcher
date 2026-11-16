import type { Dir } from "../input/pad";

export type { Dir };
export type Box = { left: number; top: number; right: number; bottom: number };

const cx = (b: Box) => (b.left + b.right) / 2;
const cy = (b: Box) => (b.top + b.bottom) / 2;

/**
 * O próximo foco na direção `dir`: nota = distância na direção + desvio lateral × 2,5.
 * Esquerda/direita exigem sobreposição vertical (o "feixe"); em cima/baixo, quem se sobrepõe
 * na horizontal ganha, e sem nenhum vale o mais próximo.
 */
export function pickNext(from: Box, cands: Box[], dir: Dir): number | null {
  const h = dir === "left" || dir === "right";
  const x = cx(from),
    y = cy(from);
  let best: number | null = null,
    bs = Infinity;
  cands.forEach((q, i) => {
    const qx = cx(q),
      qy = cy(q);
    const p = { right: qx - x, left: x - qx, down: qy - y, up: y - qy }[dir];
    if (p <= 4) return;
    const inBeam = h ? q.bottom > from.top && q.top < from.bottom : q.right > from.left && q.left < from.right;
    if (h && !inBeam) return;
    const s = h ? Math.abs(qy - y) : Math.abs(qx - x);
    const score = p + s * 2.5 - (inBeam ? 1e5 : 0);
    if (score < bs) {
      bs = score;
      best = i;
    }
  });
  return best;
}

/** O mais próximo pelo centro; usado quando o elemento em foco some. */
export function nearest(from: Box, cands: Box[]): number | null {
  let best: number | null = null,
    bd = Infinity;
  cands.forEach((q, i) => {
    const d = Math.hypot(cx(q) - cx(from), cy(q) - cy(from));
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}
