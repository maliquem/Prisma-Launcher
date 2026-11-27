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

/** Recortes guardados; passando disto sai o usado há mais tempo e o PNG dele é liberado. */
export const MAX_LOGOS = 100;

const cache = new Map<string, Promise<string>>();
/** Recortes prontos, lidos na hora: rever um jogo não passa de novo pelo original. Em ordem de uso. */
const ready = new Map<string, string>();

function keep(src: string, out: string) {
  ready.set(src, out);
  for (const [old, url] of ready) {
    if (ready.size <= MAX_LOGOS) break;
    ready.delete(old);
    cache.delete(old);
    // Igual ao endereço de origem: não houve recorte, não há `blob:` nosso a liberar.
    if (url !== old) URL.revokeObjectURL(url);
  }
}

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
 * Os `MAX_LOGOS` usados por último ficam guardados por endereço; um que saiu é recortado de novo.
 */
export function useTrimmedLogo(src: string | undefined): string | null | undefined {
  const [, redraw] = useState(0);
  const out = src ? ready.get(src) : undefined;
  if (src && out !== undefined) {
    // Em uso: vai para o fim da fila de saída.
    ready.delete(src);
    ready.set(src, out);
  }
  const missing = !!src && out === undefined;
  useEffect(() => {
    if (!src || !missing) return;
    let alive = true;
    let p = cache.get(src);
    if (!p) {
      p = trim(src).then((done) => {
        keep(src, done);
        return done;
      });
      cache.set(src, p);
    }
    void p.then(() => alive && redraw((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [src, missing]);
  if (!src) return undefined;
  return out ?? null;
}
