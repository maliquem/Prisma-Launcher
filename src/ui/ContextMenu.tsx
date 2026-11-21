import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { CheckIcon, ChevronRightIcon } from "./icons";
import { DUR, EASE_SMOOTH } from "./motion";
import "./components.css";

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  /** Atalho mostrado à direita ("Enter", "F3"). */
  kbd?: string;
  /** Valor atual mostrado à direita ("60", "Padrão"). */
  value?: string;
  /** Ação principal, em negrito (Jogar). */
  main?: boolean;
  /** Apaga ou tira algo: texto e ícone na cor de perigo. */
  danger?: boolean;
  /** Item marcável (`menuitemcheckbox`, ou `menuitemradio` com `radio`). */
  checked?: boolean;
  radio?: boolean;
  /** Bloqueado: fica à vista, sem ação, e o próprio texto diz o porquê. */
  disabled?: boolean;
  sub?: MenuEntry[];
  onSelect?: () => void;
}
/** `"-"` é separador; `false`/`null` somem (itens que não se aplicam). */
export type MenuEntry = MenuItem | "-" | false | null | undefined;

/** Tira itens ausentes, submenus que ficam vazios e separadores no começo, no fim e repetidos. */
export function cleanEntries(entries: MenuEntry[]): (MenuItem | "-")[] {
  const out: (MenuItem | "-")[] = [];
  for (const e of entries) {
    if (!e || (e !== "-" && e.sub && cleanEntries(e.sub).length === 0)) continue;
    if (e === "-" && (out.length === 0 || out[out.length - 1] === "-")) continue;
    out.push(e);
  }
  if (out[out.length - 1] === "-") out.pop();
  return out;
}

const EDGE = 8;

/**
 * Onde o menu `w`×`h` abre no ponto (`x`, `y`) de uma janela `fw`×`fh`: vira para a esquerda e para cima
 * perto da borda. Num submenu, `alt` é a borda esquerda do menu pai: sem espaço à direita, abre ali.
 */
export function placeMenu(x: number, y: number, w: number, h: number, fw: number, fh: number, alt?: number) {
  let left = x;
  let top = y;
  if (left + w > fw - EDGE) left = alt !== undefined ? alt - w : left - w;
  left = Math.max(EDGE, Math.min(left, fw - EDGE - w));
  if (top + h > fh - EDGE) top = alt !== undefined ? fh - EDGE - h : top - h;
  top = Math.max(EDGE, top);
  return { left, top };
}

interface Point {
  x: number;
  y: number;
  /** Só nos submenus: a borda esquerda do pai. */
  alt?: number;
}

const HOVER_MS = 180;

function itemsOf(el: HTMLElement | null): HTMLElement[] {
  return [...(el?.querySelectorAll<HTMLElement>(":scope > .cmenu-item") ?? [])];
}

function Level({
  entries,
  at,
  level,
  head,
  label,
  focusFirst,
  onCloseAll,
  onBack,
}: {
  entries: MenuEntry[];
  at: Point;
  level: number;
  head?: string;
  label?: string;
  focusFirst: boolean;
  onCloseAll: (refocus: boolean) => void;
  /** Fecha este submenu e devolve o foco ao item dono. */
  onBack?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const list = cleanEntries(entries);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [sub, setSub] = useState<{ index: number; at: Point; focus: boolean } | null>(null);
  const hover = useRef<ReturnType<typeof setTimeout>>(undefined);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setPos(placeMenu(at.x, at.y, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight, at.alt));
    // A lista cresce quando os dados chegam (opções do Prisma, links): mede de novo.
  }, [at.x, at.y, at.alt, list.length]);

  useEffect(() => {
    if (focusFirst) itemsOf(ref.current)[0]?.focus({ preventScroll: true });
  }, [focusFirst]);
  useEffect(() => () => clearTimeout(hover.current), []);

  function openSub(index: number, focus: boolean) {
    const owner = itemsOf(ref.current).find((b) => b.dataset.index === String(index));
    const panel = ref.current;
    if (!owner || !panel) return;
    if (sub?.index === index) {
      if (focus) setSub({ ...sub, focus: true });
      return;
    }
    const pr = panel.getBoundingClientRect();
    const br = owner.getBoundingClientRect();
    setSub({ index, at: { x: pr.right - 4, y: br.top - 7, alt: pr.left + 4 }, focus });
  }

  function activate(item: MenuItem, index: number) {
    if (item.disabled) return;
    if (item.sub) return openSub(index, true);
    onCloseAll(true);
    item.onSelect?.();
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    // Teclas dos submenus já foram tratadas lá dentro (o portal faz o evento subir pelos níveis).
    if (e.target instanceof HTMLElement && e.target.closest(".cmenu") !== ref.current) return;
    const items = itemsOf(ref.current);
    const i = items.indexOf(document.activeElement as HTMLElement);
    const focus = (n: number) => items[(n + items.length) % items.length]?.focus({ preventScroll: false });
    const cur = i >= 0 ? (list[Number(items[i].dataset.index)] as MenuItem) : null;
    switch (e.key) {
      case "ArrowDown":
        focus(i + 1);
        break;
      case "ArrowUp":
        focus(i < 0 ? -1 : i - 1);
        break;
      case "Home":
        focus(0);
        break;
      case "End":
        focus(-1);
        break;
      case "ArrowRight":
        if (cur?.sub && !cur.disabled) openSub(Number(items[i].dataset.index), true);
        break;
      case "ArrowLeft":
        if (onBack) onBack();
        break;
      case "Escape":
        if (onBack) onBack();
        else onCloseAll(true);
        break;
      case "Enter":
      case " ":
        if (cur) activate(cur, Number(items[i].dataset.index));
        break;
      case "Tab":
        onCloseAll(true);
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

  const subItem = sub ? list[sub.index] : null;
  const origin = pos && pos.left < at.x - 1 ? "right top" : "left top";

  return (
    <>
      <motion.div
        ref={ref}
        className="popover cmenu"
        role="menu"
        aria-label={label ?? head}
        tabIndex={-1}
        data-level={level}
        style={{
          left: pos?.left ?? at.x,
          top: pos?.top ?? at.y,
          maxHeight: window.innerHeight - EDGE * 2,
          transformOrigin: origin,
          visibility: pos ? undefined : "hidden",
        }}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
        exit={{ opacity: 0, scale: 0.96, transition: { duration: DUR.quick, ease: "easeIn" } }}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        {head && (
          <div className="cmenu-head mono" aria-hidden>
            {head}
          </div>
        )}
        {list.map((item, index) => {
          if (item === "-") return <hr key={`sep-${index}`} className="cmenu-sep" />;
          const role =
            item.checked === undefined ? "menuitem" : item.radio ? "menuitemradio" : "menuitemcheckbox";
          return (
            <button
              key={`${index}-${item.label}`}
              type="button"
              className="cmenu-item"
              role={role}
              tabIndex={-1}
              data-index={index}
              data-main={item.main || undefined}
              data-danger={item.danger || undefined}
              aria-checked={item.checked === undefined ? undefined : item.checked}
              aria-disabled={item.disabled || undefined}
              aria-haspopup={item.sub ? "menu" : undefined}
              aria-expanded={item.sub ? sub?.index === index : undefined}
              onClick={() => activate(item, index)}
              onMouseEnter={(e) => {
                e.currentTarget.focus({ preventScroll: true });
                clearTimeout(hover.current);
                hover.current = setTimeout(() => {
                  if (item.sub && !item.disabled) openSub(index, false);
                  else setSub(null);
                }, HOVER_MS);
              }}
            >
              <span className="cmenu-ic">{item.icon ?? (item.checked ? <CheckIcon /> : null)}</span>
              <span className="cmenu-label">{item.label}</span>
              {item.value && <span className="cmenu-value">{item.value}</span>}
              {item.kbd && <span className="cmenu-kbd mono">{item.kbd}</span>}
              {item.sub && (
                <span className="cmenu-ic" aria-hidden>
                  <ChevronRightIcon />
                </span>
              )}
            </button>
          );
        })}
      </motion.div>
      {sub && subItem && subItem !== "-" && subItem.sub && (
        <Level
          key={sub.index}
          entries={subItem.sub}
          at={sub.at}
          level={level + 1}
          label={subItem.label}
          focusFirst={sub.focus}
          onCloseAll={onCloseAll}
          onBack={() => {
            const owner = itemsOf(ref.current).find((b) => b.dataset.index === String(sub.index));
            setSub(null);
            owner?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}

/**
 * Menu de botão direito (guia 1.10.5): abre no ponteiro e vira perto da borda; submenu abre ao lado,
 * ou à esquerda sem espaço; rola em janela baixa. Setas, Home e End andam; → abre o submenu; ← e Esc
 * voltam; Tab, Esc no primeiro nível, clique fora ou a janela perder o foco fecham. Ao fechar pelo
 * teclado ou por uma escolha, `onClose(true)` pede o foco de volta em quem abriu.
 */
export default function ContextMenu({
  x,
  y,
  entries,
  head,
  label,
  onClose,
}: {
  x: number;
  y: number;
  entries: MenuEntry[];
  head?: string;
  label: string;
  onClose: (refocus: boolean) => void;
}) {
  useEffect(() => {
    const outside = (e: MouseEvent) => {
      if (!(e.target instanceof Element && e.target.closest(".cmenu"))) onClose(false);
    };
    const away = () => onClose(false);
    document.addEventListener("mousedown", outside, true);
    window.addEventListener("resize", away);
    window.addEventListener("blur", away);
    return () => {
      document.removeEventListener("mousedown", outside, true);
      window.removeEventListener("resize", away);
      window.removeEventListener("blur", away);
    };
  }, [onClose]);

  return createPortal(
    <Level entries={entries} at={{ x, y }} level={0} head={head} label={label} focusFirst onCloseAll={onClose} />,
    document.body,
  );
}
