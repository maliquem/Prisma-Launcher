import { useEffect, useRef } from "react";
import { useT } from "../data/i18n";
import { useSetSetting, useSetting } from "../data/queries";
import { useToast } from "./Toast";

/** Igual a `RECOVERED_KEY` em `crates/launcher-core/src/library/db.rs`. */
export const RECOVERED_KEY = "library.recovered_from";
/** Igual a `RECOVERED_KIND_KEY`: `wal`, `copy`, `missing` ou `new` (biblioteca nova). */
const RECOVERED_KIND_KEY = "library.recovered_kind";
const MESSAGE = {
  wal: "library.recovered_wal",
  copy: "library.recovered_copy",
  missing: "library.recovered_missing",
} as const;

/** Banco corrompido guardado de lado ao abrir: avisa o que foi feito e onde ele ficou, uma vez. */
export function useRecoveredNotice(): void {
  const t = useT();
  const toast = useToast();
  const path = useSetting(RECOVERED_KEY, "").value;
  const kind = useSetting(RECOVERED_KIND_KEY, "");
  const { mutate } = useSetSetting();
  const shown = useRef("");
  useEffect(() => {
    // Espera o tipo chegar: sem ele, o aviso diria "biblioteca nova" para uma que voltou inteira.
    if (!path || kind.isPending || shown.current === path) return;
    shown.current = path;
    const key = MESSAGE[kind.value as keyof typeof MESSAGE] ?? "library.recovered";
    toast.show(t(key, { path }), { tone: "error", duration: 0 });
    mutate({ key: RECOVERED_KEY, value: "" });
  }, [path, kind.isPending, kind.value, toast, t, mutate]);
}
