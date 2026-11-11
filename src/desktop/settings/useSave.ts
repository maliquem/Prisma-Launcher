import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { errorText } from "../../data/errors";
import { keys } from "../../data/keys";
import { useSetSetting } from "../../data/queries";
import { useToast } from "../../ui/Toast";

/**
 * Grava uma configuração na hora na cache (o tema muda sem esperar o núcleo); se o núcleo falhar,
 * volta o valor anterior e avisa.
 */
export function useSave(): (key: string, value: string, previous: string) => void {
  const qc = useQueryClient();
  const toast = useToast();
  const { mutate } = useSetSetting();
  return useCallback(
    (key, value, previous) => {
      qc.setQueryData(keys.setting(key), value);
      mutate(
        { key, value },
        {
          onError: (e) => {
            qc.setQueryData(keys.setting(key), previous);
            toast.show(errorText(e), { tone: "error" });
          },
        },
      );
    },
    [qc, mutate, toast],
  );
}
