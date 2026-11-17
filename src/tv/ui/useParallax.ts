import { useEffect, type RefObject } from "react";

/**
 * Parallax: a rolagem dos contêineres `[data-sx]`/`[data-sy]` dentro de `root` vira `--px`/`--py`
 * no próprio `root`, e as camadas `.tv-par` andam uma fração disso (tv.css).
 */
export function useParallax(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const on = (e: Event) => {
      const t = e.target as HTMLElement;
      if (t.dataset?.sx !== undefined) el.style.setProperty("--px", String(t.scrollLeft));
      if (t.dataset?.sy !== undefined) el.style.setProperty("--py", String(t.scrollTop));
    };
    el.addEventListener("scroll", on, true);
    return () => el.removeEventListener("scroll", on, true);
  }, [root]);
}
