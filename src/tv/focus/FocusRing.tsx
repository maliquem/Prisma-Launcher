import { useEffect, useRef } from "react";
import { useFocus } from "./Focus";

const RO = 7; // folga do anel em volta do elemento

/** Anel de foco: persegue o elemento em foco a cada quadro; `data-ring="bar"` vira barra à esquerda. */
export function FocusRing() {
  const { focused } = useFocus();
  const ref = useRef<HTMLDivElement>(null);
  const target = useRef(focused);
  target.current = focused;

  // Raio do anel segue o do alvo (≥ 24 vira pílula).
  useEffect(() => {
    const ring = ref.current;
    if (!ring || !focused) return;
    const t = focused.querySelector<HTMLElement>("[data-rt]") ?? focused;
    const br = parseFloat(getComputedStyle(t).borderTopLeftRadius) || 0;
    ring.style.setProperty("--rr", `${br >= 24 ? 999 : br + RO}px`);
  }, [focused]);

  useEffect(() => {
    const ring = ref.current;
    if (!ring) return;
    const stage = ring.closest<HTMLElement>("[data-stage]");
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const p = { x: 0, y: 0, w: 0, h: 0 };
    let lastBar: boolean | null = null;
    let raf = 0;
    const tick = () => {
      const el = target.current;
      if (el?.isConnected && stage) {
        const s = stage.getBoundingClientRect();
        const k = s.width / 1920 || 1;
        const r = (el.querySelector("[data-rt]") ?? el).getBoundingClientRect();
        const bar = el.dataset.ring === "bar";
        const x = (r.left - s.left) / k,
          y = (r.top - s.top) / k,
          w = r.width / k,
          h = r.height / k;
        const T = bar
          ? { x: x - 30, y: y + h * 0.18, w: 4, h: h * 0.64 }
          : { x: x - RO, y: y - RO, w: w + 2 * RO, h: h + 2 * RO };
        const visible = ring.classList.contains("vis");
        const a = reduce?.matches || !visible || bar !== lastBar ? 1 : 0.3;
        lastBar = bar;
        for (const key of ["x", "y", "w", "h"] as const) p[key] += (T[key] - p[key]) * a;
        ring.style.transform = `translate(${p.x}px,${p.y}px)`;
        ring.style.width = `${p.w}px`;
        ring.style.height = `${p.h}px`;
        ring.classList.toggle("bar", bar);
        ring.classList.add("vis");
      } else ring.classList.remove("vis");
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <div ref={ref} className="tv-ring" aria-hidden />;
}
