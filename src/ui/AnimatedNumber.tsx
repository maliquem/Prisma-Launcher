import { motion } from "motion/react";
import { DUR } from "./motion";

const reduced = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Número que troca com sutileza: cada caractere tem a chave posição + valor, então só os que
 * mudaram remontam e sobem 4px com opacidade. Sem elemento de saída; com reduced motion, troca direta.
 */
export default function AnimatedNumber({
  value,
  format = String,
}: {
  value: number;
  format?: (n: number) => string;
}) {
  const reduce = reduced();
  return (
    <span className="anum">
      {[...format(value)].map((ch, i) => (
        <motion.span
          key={`${i}-${ch}`}
          className="anum-char"
          initial={reduce ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DUR.quick }}
        >
          {ch}
        </motion.span>
      ))}
    </span>
  );
}
