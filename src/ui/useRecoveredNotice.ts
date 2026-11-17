import { useEffect, useRef } from "react";
import { useT } from "../data/i18n";
import { useSetSetting, useSetting } from "../data/queries";
import { useToast } from "./Toast";

/** Igual a `RECOVERED_KEY` em `crates/launcher-core/src/library/db.rs`. */
export const RECOVERED_KEY = "library.recovered_from";

/** Banco corrompido guardado de lado ao abrir: avisa onde ele ficou, uma vez. */
export function useRecoveredNotice(): void {
  const t = useT();
  const toast = useToast();
  const path = useSetting(RECOVERED_KEY, "").value;
  const { mutate } = useSetSetting();
  const shown = useRef("");
  useEffect(() => {
    if (!path || shown.current === path) return;
    shown.current = path;
    toast.show(t("library.recovered", { path }), { tone: "error", duration: 0 });
    mutate({ key: RECOVERED_KEY, value: "" });
  }, [path, toast, t, mutate]);
}
