import { pickNext, type Box } from "../tv/focus/engine";
import type { Action, Dir } from "../tv/input/pad";

/** Abas do overlay, na ordem pedida; a do Prisma some sem o Prisma. */
export const TABS = ["home", "social", "prisma", "achievements", "captures", "browser"] as const;
export type Tab = (typeof TABS)[number];

export const tabsFor = (prisma: boolean): Tab[] => TABS.filter((t) => prisma || t !== "prisma");

/** Próxima aba dando a volta: depois da última vem a primeira, antes da primeira vem a última. */
export function wrapTab(tabs: readonly Tab[], cur: Tab, d: 1 | -1): Tab {
  const i = Math.max(0, tabs.indexOf(cur));
  return tabs[(i + d + tabs.length) % tabs.length];
}

const FOCUSABLE = "button, input, select, textarea, a[href], [tabindex]:not([tabindex='-1'])";

/** O que o controle pode focar dentro de `root`: visível e ligado. */
export function focusables(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => {
    if ((el as HTMLButtonElement).disabled || el.closest("fieldset:disabled, [inert], [aria-hidden=true]")) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

const box = (el: Element): Box => el.getBoundingClientRect();

/** Próximo foco do direcional a partir de `from`. */
export function nextFocus(from: HTMLElement, all: HTMLElement[], dir: Dir): HTMLElement | null {
  const others = all.filter((el) => el !== from);
  const i = pickNext(box(from), others.map(box), dir);
  return i === null ? null : others[i];
}

/** Lista aberta do overlay (`PadSelect`): enquanto houver, as ações do controle vão para ela. */
export const overlayMenu: { act: ((a: Action) => void) | null } = { act: null };

/** Controles que o direcional ajusta em vez de sair deles: deslizante, lista e `data-adjust`. */
export const adjustable = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLSelectElement ||
  (el instanceof HTMLInputElement && el.type === "range") ||
  (el instanceof HTMLElement && el.dataset.adjust !== undefined);

/** Muda o valor como a pessoa mudaria (o React vê o evento). `data-adjust` recebe o evento `adjust`. */
export function nudge(el: HTMLElement, d: 1 | -1) {
  if (!(el instanceof HTMLSelectElement || el instanceof HTMLInputElement)) {
    el.dispatchEvent(new CustomEvent("adjust", { detail: d }));
    return;
  }
  if (el instanceof HTMLSelectElement) {
    const n = el.options.length;
    if (!n) return;
    el.selectedIndex = (el.selectedIndex + d + n) % n;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  const step = Number(el.step) || 1;
  const v = Math.min(Number(el.max || 100), Math.max(Number(el.min || 0), Number(el.value) + d * step));
  // O React escuta o setter nativo: atribuir `value` direto passaria despercebido.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, String(v));
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Campo de texto: o teclado é dele (só o Esc fecha o overlay). */
export const typing = (el: EventTarget | null) =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLElement && el.isContentEditable) ||
  (el instanceof HTMLInputElement && !["range", "checkbox", "radio", "button"].includes(el.type));

/** Duração da sessão em `h:mm:ss`. */
export function clock(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${mm}:${ss}`;
}
