import { type RefObject, useEffect } from "react";
import { levelOf, subscribeLevels } from "../../data/social/voice";

/** Acima disso a pessoa conta como falando (anel aceso, nome no indicador). */
export const SPEAKING = 0.15;

/** Liga o nível de voz de `nodeId` ao `--lvl` do elemento e ao `data-speaking`, sem re-render. */
export function useVoiceLevels(nodeId: string, ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const apply = () => {
      const el = ref.current;
      if (!el) return;
      const l = levelOf(nodeId);
      el.style.setProperty("--lvl", l.toFixed(2));
      el.toggleAttribute("data-speaking", l > SPEAKING);
    };
    apply();
    return subscribeLevels(apply);
  }, [nodeId, ref]);
}
