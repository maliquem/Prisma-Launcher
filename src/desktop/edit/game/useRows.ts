import { useRef, useState } from "react";

/** Lista com chaves estáveis, para a animação de `layout` seguir a linha ao trocar de lugar. */
export function useRows<T>(items: T[], set: (v: T[]) => void) {
  const next = useRef(items.length);
  const [ids, setIds] = useState(() => items.map((_, i) => i));
  const keys = ids.length === items.length ? ids : items.map((_, i) => i);
  const apply = (v: T[], k: number[]) => {
    set(v);
    setIds(k);
  };
  return {
    keys,
    edit: (i: number, p: Partial<T>) => apply(items.map((x, n) => (n === i ? { ...x, ...p } : x)), keys),
    add: (x: T) => apply([...items, x], [...keys, next.current++]),
    remove: (i: number) => apply(items.filter((_, n) => n !== i), keys.filter((_, n) => n !== i)),
    move(i: number, j: number) {
      const v = [...items];
      const k = [...keys];
      [v[i], v[j]] = [v[j], v[i]];
      [k[i], k[j]] = [k[j], k[i]];
      apply(v, k);
    },
  };
}

