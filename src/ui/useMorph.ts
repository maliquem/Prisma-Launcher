import { useEffect, useMemo, useRef } from "react";
import { useReducedMotionConfig, type TargetAndTransition, type Variants } from "motion/react";
import { DUR, EASE_SMOOTH, STAGGER_MAX } from "./motion";

/** Quantos itens que saíram ainda animam (os outros somem na hora). */
export const MORPH_MAX_EXIT = 24;
/** Acima disso a troca vira um crossfade simples, sem deslize nem escalonamento. */
export const MORPH_CROSSFADE = 60;

/**
 * Como a lista mudou desde o último commit: "still" (primeira vez ou movimento reduzido),
 * "morph" (entra, sai e desliza) ou "fade" (mudou muita coisa).
 */
export interface Morph {
  mode: "still" | "morph" | "fade";
  /** Id que entrou → ordem dele entre os que entraram (para o escalonamento). */
  entered: Map<number, number>;
  /** Ids que saíram e ainda animam a saída (até `MORPH_MAX_EXIT`). */
  left: Set<number>;
}

export const STILL: Morph = { mode: "still", entered: new Map(), left: new Set() };

export function diffIds(prev: readonly number[], next: readonly number[]): Morph {
  const before = new Set(prev);
  const after = new Set(next);
  const entered = new Map<number, number>();
  for (const id of next) if (!before.has(id)) entered.set(id, entered.size);
  const gone = prev.filter((id) => !after.has(id));
  if (entered.size === 0 && gone.length === 0) return STILL;
  const mode = entered.size + gone.length > MORPH_CROSSFADE ? "fade" : "morph";
  return { mode, entered, left: new Set(gone.slice(0, MORPH_MAX_EXIT)) };
}

/**
 * Compara os ids visíveis com os do último commit e diz quem entrou e quem saiu.
 * O resultado só muda quando `ids` muda, então trocar a seleção não reanima nada.
 */
export function useMorph(ids: readonly number[]): Morph {
  // Segue o `MotionConfig` (sistema hoje, opção do launcher se vier).
  const reduce = useReducedMotionConfig();
  const committed = useRef<readonly number[] | null>(null);
  const morph = useMemo(
    () => (committed.current === null ? STILL : diffIds(committed.current, ids)),
    [ids],
  );
  useEffect(() => {
    committed.current = ids;
  }, [ids]);
  return reduce ? STILL : morph;
}

const SHOWN: TargetAndTransition = { opacity: 1, y: 0, scale: 1 };

/**
 * Propriedades de `motion` para um item da lista. A saída lê o `Morph` do `custom` do
 * `AnimatePresence` (quem sai não recebe props novas): só anima quem saiu pelo filtro;
 * quem só rolou para fora da janela virtual some na hora.
 */
export function morphItem(m: Morph, id: number) {
  const order = m.entered.get(id);
  const variants: Variants = {
    exit: (cur: Morph = m) =>
      cur.left.has(id)
        ? {
            opacity: 0,
            scale: cur.mode === "fade" ? 1 : 0.94,
            transition: { duration: DUR.exit, ease: EASE_SMOOTH },
          }
        : { opacity: 0, transition: { duration: 0 } },
  };
  return {
    layout: m.mode === "morph" ? ("position" as const) : false,
    initial:
      order === undefined
        ? (false as const)
        : m.mode === "fade"
          ? { opacity: 0 }
          : { opacity: 0, y: 8, scale: 0.98 },
    animate: SHOWN,
    exit: "exit",
    variants,
    transition: {
      duration: DUR.enter,
      ease: EASE_SMOOTH,
      delay: m.mode === "morph" && order !== undefined ? Math.min(order, STAGGER_MAX) * DUR.step : 0,
      layout: { duration: DUR.glide, ease: EASE_SMOOTH },
    },
  };
}
