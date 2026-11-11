import { useCallback } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useToast } from "../../ui/Toast";

/** Abre o jogo; se falhar, mostra o erro num aviso. */
export function useLaunch(): (id: number) => void {
  const toast = useToast();
  return useCallback(
    (id: number) => {
      api.launchGame(id).catch((e: unknown) => {
        toast.show(errorText(e), { tone: "error" });
      });
    },
    [toast],
  );
}
