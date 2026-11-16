import { useEffect } from "react";
import { useFocus, useFocusAction } from "../focus/Focus";
import type { Action } from "../input/pad";

/**
 * Camada sobre a tela: prende o foco em `ref` enquanto montada (ao sair, o foco volta a quem
 * estava antes) e B fecha. `extra` trata as outras ações da camada.
 */
export function useLayer(
  ref: React.RefObject<HTMLElement | null>,
  onClose: () => void,
  extra?: (a: Action) => boolean,
) {
  const { pushLayer } = useFocus();
  useEffect(() => (ref.current ? pushLayer(ref.current) : undefined), [ref, pushLayer]);
  useFocusAction(ref, (a) => {
    if (a === "back") {
      onClose();
      return true;
    }
    return extra?.(a) ?? false;
  });
}
