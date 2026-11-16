import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Palco fixo de 1920×1080, escalado para caber na janela; `--k` é a escala. */
export function Stage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const w = window.innerWidth,
        h = window.innerHeight;
      if (w > 0 && h > 0) el.style.setProperty("--k", String(Math.min(w / 1920, h / 1080)));
    };
    fit();
    window.addEventListener("resize", fit);
    // A janela pode nascer com 0×0 e só ganhar tamanho depois (tela cheia entrando).
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    ro?.observe(document.documentElement);
    return () => {
      window.removeEventListener("resize", fit);
      ro?.disconnect();
    };
  }, []);
  return (
    <div className="tv-viewport">
      <div ref={ref} className="tv-stage" data-stage>
        {children}
      </div>
    </div>
  );
}
