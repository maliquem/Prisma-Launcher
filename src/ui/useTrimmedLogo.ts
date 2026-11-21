import { useEffect, useState } from "react";

/** Abaixo disto o pixel conta como transparente (sombras quase invisíveis não seguram a borda). */
const ALPHA_MIN = 12;

/** Caixa dos pixels visíveis de uma imagem RGBA; `null` se toda transparente. */
export function alphaBounds(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): { x: number; y: number; w: number; h: number } | null {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < ALPHA_MIN) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Lado maior do recorte: logos de 8K (alguns passam de 10 MB) viram uma cópia que ainda sobra na TV em 4K. */
export const MAX_SIDE = 2048;

/** Escala (até 1) que põe o lado maior em `max`. */
export function fitScale(w: number, h: number, max = MAX_SIDE): number {
  return Math.min(1, max / Math.max(w, h, 1));
}

const cache = new Map<string, Promise<string>>();
/** Recortes prontos, lidos na hora: rever um jogo não passa de novo pelo original. */
const ready = new Map<string, string>();

function trim(src: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onerror = () => resolve(src);
    img.onload = () => {
      try {
        const s = fitScale(img.naturalWidth, img.naturalHeight);
        const w = Math.max(1, Math.round(img.naturalWidth * s));
        const h = Math.max(1, Math.round(img.naturalHeight * s));
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) return resolve(src);
        ctx.drawImage(img, 0, 0, w, h);
        const b = alphaBounds(ctx.getImageData(0, 0, w, h).data, w, h);
        // Sem sobra que valha (menos de 2% em cada lado): a original, ou a cópia reduzida se ela era grande.
        const box = !b || (b.w > w * 0.96 && b.h > h * 0.96) ? null : b;
        if (!box && s === 1) return resolve(src);
        const r = box ?? { x: 0, y: 0, w, h };
        const out = document.createElement("canvas");
        out.width = r.w;
        out.height = r.h;
        out.getContext("2d")?.drawImage(c, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
        out.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : src), "image/png");
      } catch {
        // Canvas "sujo" (sem CORS no protocolo de arquivos): mostra o logo como veio.
        resolve(src);
      }
    };
    img.src = src;
  });
}

/**
 * Logo sem a margem transparente, para ocupar o espaço todo. `null` enquanto o recorte não fica pronto (quem usa
 * guarda o espaço e não mostra nada, para o logo não aparecer e trocar logo em seguida); `undefined` sem logo.
 * O resultado fica guardado por endereço durante a sessão.
 */
export function useTrimmedLogo(src: string | undefined): string | null | undefined {
  const [done, setDone] = useState<{ src: string; out: string } | null>(null);
  useEffect(() => {
    if (!src || ready.has(src)) return;
    let alive = true;
    let p = cache.get(src);
    if (!p) {
      p = trim(src).then((out) => {
        ready.set(src, out);
        return out;
      });
      cache.set(src, p);
    }
    p.then((out) => alive && setDone({ src, out }));
    return () => {
      alive = false;
    };
  }, [src]);
  if (!src) return undefined;
  return ready.get(src) ?? (done?.src === src ? done.out : null);
}
