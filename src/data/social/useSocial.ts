import { useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import { handleSocialEvent } from "./events";
import type { SocialEvent } from "./types";

/**
 * Ouve `social-event` enquanto o componente existir; monte uma vez por janela.
 * `extra` recebe cada evento depois do tratamento comum (os avisos usam).
 */
export function useSocial(extra?: (e: SocialEvent) => void): void {
  const qc = useQueryClient();
  const extraRef = useRef(extra);
  extraRef.current = extra;
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    listen<SocialEvent>("social-event", (ev) => {
      handleSocialEvent(qc, ev.payload);
      extraRef.current?.(ev.payload);
    })
      .then((unlisten) => {
        if (cancelled) unlisten();
        else stop = unlisten;
      })
      .catch(() => {
        // Fora do Tauri (vite no navegador) não há eventos.
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [qc]);
}
