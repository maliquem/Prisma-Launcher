import { useSyncExternalStore } from "react";
import type { Lang } from "../types";

type Dict = Record<string, string>;

const dicts: Partial<Record<Lang, Dict>> = {};
const loaders: Record<Lang, () => Promise<{ default: Dict }>> = {
  "pt-BR": () => import("./pt-BR.json"),
  en: () => import("./en.json"),
};

export const LANGS: readonly Lang[] = ["pt-BR", "en"];

/** `pt`, `pt-PT`, `pt-BR` -> pt-BR; qualquer outro idioma -> en. */
export function detectLang(tag: string | undefined | null): Lang {
  return tag?.toLowerCase().startsWith("pt") ? "pt-BR" : "en";
}

export function isLang(v: unknown): v is Lang {
  return v === "pt-BR" || v === "en";
}

let current: Lang = detectLang(
  typeof navigator === "undefined" ? undefined : navigator.language,
);
const listeners = new Set<() => void>();

/** Carrega o JSON do idioma pedido sob demanda (apenas o idioma ativo entra na abertura). */
export async function loadLang(lang: Lang): Promise<void> {
  if (dicts[lang]) return;
  const mod = await loaders[lang]();
  dicts[lang] = mod.default;
  if (current === lang) listeners.forEach((l) => l());
}

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  if (!dicts[lang]) {
    void loadLang(lang).then(() => setLang(lang));
    return;
  }
  if (lang === current) return;
  current = lang;
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang;
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/**
 * Texto traduzido; `{nome}` é trocado por `params.nome`. Chave ausente mostra a própria chave.
 * Com `count === 1`, usa `chave_one` se existir (pt e en: só o 1 é singular; 0 fica no plural).
 */
export function t(
  key: string,
  params?: Record<string, string | number>,
): string {
  const dict = dicts[current];
  const raw = (params?.count === 1 ? dict?.[`${key}_one`] : undefined) ?? dict?.[key];
  if (raw === undefined) {
    if (import.meta.env.DEV) {
      console.warn(`[i18n] chave ausente (${current}): ${key}`);
    }
    return key;
  }
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in params ? String(params[name]) : m,
  );
}

/** Hook: devolve `t` e refaz a tela quando o idioma muda. */
export function useT(): typeof t {
  useSyncExternalStore(subscribe, getLang, getLang);
  return t;
}

export const dictionaries = dicts as Record<Lang, Dict>;

export function hasKey(key: string): boolean {
  return key in (dicts[current] ?? {});
}
