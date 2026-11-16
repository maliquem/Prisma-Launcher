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

const cache = new Map<string, Promise<string>>();

function trim(src: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onerror = () => resolve(src);
    img.onload = () => {
      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) return resolve(src);
        ctx.drawImage(img, 0, 0);
        const b = alphaBounds(ctx.getImageData(0, 0, w, h).data, w, h);
        // Sem sobra que valha (menos de 2% em cada lado), fica a original.
        if (!b || (b.w > w * 0.96 && b.h > h * 0.96)) return resolve(src);
        const out = document.createElement("canvas");
        out.width = b.w;
        out.height = b.h;
        out.getContext("2d")?.drawImage(c, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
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
 * Logo sem a margem transparente, para ocupar o espaço todo. Mostra o original até o recorte
 * ficar pronto; o resultado fica guardado por endereço durante a sessão.
 */
export function useTrimmedLogo(src: string | undefined): string | undefined {
  const [done, setDone] = useState<{ src: string; out: string } | null>(null);
  useEffect(() => {
    if (!src) return;
    let alive = true;
    let p = cache.get(src);
    if (!p) {
      p = trim(src);
      cache.set(src, p);
    }
    p.then((out) => alive && setDone({ src, out }));
    return () => {
      alive = false;
    };
  }, [src]);
  return src && done?.src === src ? done.out : src;
}
