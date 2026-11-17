import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Action } from "../input/pad";
import { nearest, pickNext, type Box, type Dir } from "./engine";

export interface FocusApi {
  focused: HTMLElement | null;
  setFocus(el: HTMLElement | null | undefined): void;
  /** `false` quando não há candidato na direção (quem chama faz o tranco). */
  move(d: Dir): boolean;
  /** Prende o foco em `root` até chamar a função devolvida, que devolve o foco anterior. */
  pushLayer(root: HTMLElement): () => void;
  /** Liga um handler ao elemento; `true` consome a ação (o motor não move). Devolve o desligar. */
  registerAction(el: HTMLElement, fn: (a: Action) => boolean): () => void;
  /** Entrega a ação ao elemento em foco e depois aos pais dele; `true` se alguém consumiu. */
  act(a: Action): boolean;
}

const Ctx = createContext<FocusApi | null>(null);

export function useFocus(): FocusApi {
  const api = useContext(Ctx);
  if (!api) throw new Error("useFocus fora do FocusProvider");
  return api;
}

const box = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
};
const visible = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 || r.height > 0;
};
const candidates = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>("[data-f]")].filter((e) => !e.closest("[inert]") && visible(e));

/** Dentro da área visível de cada contêiner rolável acima dele (o que foi rolado para fora não conta). */
const inView = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  for (let c = el.parentElement?.closest<HTMLElement>("[data-sx],[data-sy]"); c; c = c.parentElement?.closest<HTMLElement>("[data-sx],[data-sy]")) {
    const cr = c.getBoundingClientRect();
    if (cr.width === 0 && cr.height === 0) continue;
    if (r.right <= cr.left || r.left >= cr.right || r.bottom <= cr.top || r.top >= cr.bottom) return false;
  }
  return true;
};

/** Escala do palco (o `Stage` marca `data-stage`), para converter pixels de tela em CSS. */
function stageScale(el: Element): number {
  const s = el.closest("[data-stage]");
  if (!s) return 1;
  const w = s.getBoundingClientRect().width;
  return w > 0 ? w / 1920 : 1;
}

/**
 * Rola os contêineres `[data-sx]`/`[data-sy]` até `el` caber com a margem `data-pad`.
 * `data-sy="center"` centraliza; `data-sy="start"` põe o topo do bloco `[data-snap]` de `el` no topo.
 */
export function reveal(el: HTMLElement) {
  const k = stageScale(el);
  const r = el.getBoundingClientRect();
  for (let c = el.parentElement; c; c = c.parentElement) {
    const sx = c.dataset.sx,
      sy = c.dataset.sy;
    if (sx === undefined && sy === undefined) continue;
    const cr = c.getBoundingClientRect();
    const p = Number(c.dataset.pad ?? 60) * k;
    let dx = 0,
      dy = 0;
    if (sx !== undefined) {
      if (r.left < cr.left + p) dx = r.left - cr.left - p;
      else if (r.right > cr.right - p) dx = r.right - cr.right + p;
    }
    if (sy === "center") dy = r.top + r.height / 2 - (cr.top + cr.height / 2);
    else if (sy === "start") dy = (el.closest("[data-snap]") ?? el).getBoundingClientRect().top - cr.top - p;
    else if (sy !== undefined) {
      if (r.top < cr.top + p) dy = r.top - cr.top - p;
      else if (r.bottom > cr.bottom - p) dy = r.bottom - cr.bottom + p;
    }
    if (!dx && !dy) continue;
    // Segurando o direcional, cada passo novo reiniciaria a rolagem suave antes dela andar: a
    // lista ficava parada e descia tudo ao soltar. Passos seguidos rolam na hora.
    const now = performance.now();
    const held = now - (lastScroll.get(c) ?? -Infinity) < 350;
    lastScroll.set(c, now);
    c.scrollBy?.({ left: dx / k, top: dy / k, behavior: held ? "instant" : "smooth" });
  }
}

const lastScroll = new WeakMap<HTMLElement, number>();

/** `registerAction` com o handler mais recente, sem religar a cada render. */
export function useFocusAction(ref: React.RefObject<HTMLElement | null>, fn: (a: Action) => boolean) {
  const { registerAction } = useFocus();
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const el = ref.current;
    return el ? registerAction(el, (a) => latest.current(a)) : undefined;
  }, [ref, registerAction]);
}

export function FocusProvider({ children }: { children: ReactNode }) {
  const base = useRef<HTMLDivElement>(null);
  const layers = useRef<{ root: HTMLElement; ret: HTMLElement | null }[]>([]);
  const cur = useRef<HTMLElement | null>(null);
  const last = useRef<Box | null>(null);
  // Retorno de uma camada que caiu numa tela ainda inerte (outra camada abre no mesmo instante):
  // a próxima camada herda esse retorno.
  const orphan = useRef<HTMLElement | null>(null);
  const [focused, setFocused] = useState<HTMLElement | null>(null);
  const handlers = useRef(new WeakMap<HTMLElement, (a: Action) => boolean>());

  const top = () => layers.current.at(-1)?.root ?? base.current;

  const setFocus = useCallback((el: HTMLElement | null | undefined) => {
    // Nunca num elemento inerte (tela escondida embaixo): A ou B iriam para a tela errada.
    if (!el || el === cur.current || el.closest("[inert]")) return;
    orphan.current = null;
    cur.current?.classList.remove("is-f");
    el.classList.add("is-f");
    cur.current = el;
    last.current = box(el);
    setFocused(el);
    reveal(el);
  }, []);

  const move = useCallback(
    (d: Dir) => {
      const root = top();
      if (!root) return false;
      const all = candidates(root).filter((e) => e !== cur.current);
      if (!cur.current || !cur.current.isConnected || !root.contains(cur.current)) {
        setFocus(all[0]);
        return !!all[0];
      }
      const from = box(cur.current);
      // Primeiro, a ordem do contêiner que rola nesse eixo (fileiras, blocos), mesmo o que está
      // rolado para fora; só sem vizinho ali vale o resto da tela, e só o que está à vista.
      const axis = d === "up" || d === "down" ? "[data-sy]" : "[data-sx]";
      const scroller = cur.current.parentElement?.closest(axis);
      const pools = scroller ? [all.filter((e) => scroller.contains(e)), all.filter(inView)] : [all.filter(inView)];
      for (const pool of pools) {
        const i = pickNext(from, pool.map(box), d);
        if (i === null) continue;
        setFocus(pool[i]);
        return true;
      }
      return false;
    },
    [setFocus],
  );

  const pushLayer = useCallback(
    (root: HTMLElement) => {
      const entry = { root, ret: orphan.current ?? cur.current };
      layers.current.push(entry);
      setFocus(root.querySelector<HTMLElement>("[data-f].on, [data-f]") ?? undefined);
      return () => {
        layers.current = layers.current.filter((l) => l !== entry);
        const layer = top();
        const back = entry.ret?.isConnected ? entry.ret : layer ? candidates(layer)[0] : undefined;
        if (back?.closest("[inert]")) orphan.current = back;
        else if (back) {
          cur.current = null; // força a troca mesmo se for o mesmo elemento
          setFocus(back);
        }
      };
    },
    [setFocus],
  );

  // Se o elemento em foco sair do DOM, o foco vai para o vizinho mais próximo de onde ele estava.
  useEffect(() => {
    const root = base.current;
    if (!root) return;
    const mo = new MutationObserver(() => {
      const el = cur.current;
      if (!el || el.isConnected || !last.current) return;
      const layer = top();
      if (!layer) return;
      const all = candidates(layer);
      const i = nearest(last.current, all.map(box));
      cur.current = null;
      if (i !== null) setFocus(all[i]);
      else setFocused(null);
    });
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [setFocus]);

  const registerAction = useCallback((el: HTMLElement, fn: (a: Action) => boolean) => {
    handlers.current.set(el, fn);
    return () => {
      if (handlers.current.get(el) === fn) handlers.current.delete(el);
    };
  }, []);
  // Como evento do DOM: do elemento em foco para os pais, até um handler consumir.
  const act = useCallback((a: Action) => {
    const el = cur.current;
    if (!el?.isConnected) return false;
    for (let n: HTMLElement | null = el; n && n !== base.current; n = n.parentElement)
      if (handlers.current.get(n)?.(a)) return true;
    return false;
  }, []);

  const api = useMemo<FocusApi>(
    () => ({ focused, setFocus, move, pushLayer, registerAction, act }),
    [focused, setFocus, move, pushLayer, registerAction, act],
  );
  return (
    <Ctx.Provider value={api}>
      <div ref={base} className="tv-focus-root">
        {children}
      </div>
    </Ctx.Provider>
  );
}
