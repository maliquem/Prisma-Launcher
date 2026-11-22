import { hasKey, t as defaultT } from "./i18n";
import type { CommandError } from "./types";

export function isCommandError(e: unknown): e is CommandError {
  if (typeof e !== "object" || e === null) return false;
  const o = e as Record<string, unknown>;
  return (
    typeof o.code === "string" &&
    typeof o.params === "object" &&
    o.params !== null
  );
}

type Translate = (
  key: string,
  params?: Record<string, string | number>,
) => string;

/** Texto traduzido de um erro de comando. Nunca expõe `params.message`. */
export function errorText(e: unknown, tr: Translate = defaultT): string {
  if (isCommandError(e)) {
    const key = `error.${e.code}`;
    if (hasKey(key)) {
      const params: Record<string, string | number> = {};
      for (const [k, v] of Object.entries(e.params)) {
        if (k === "message") continue;
        if (typeof v === "string" || typeof v === "number") params[k] = v;
      }
      // O campo vem como nome do patch (`terms.platform`, `releaseDate`): mostra o rótulo da tela.
      if (e.code === "invalid_field" && typeof params.field === "string") {
        const f = params.field;
        const label = f.startsWith("terms.") ? `gameEdit.term.${f.slice(6)}` : `gameEdit.${f}`;
        if (hasKey(label)) params.field = tr(label);
      }
      return tr(key, params);
    }
  }
  return tr("error.unknown");
}
