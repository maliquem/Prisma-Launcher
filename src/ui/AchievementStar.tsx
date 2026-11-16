import { motion } from "motion/react";
import { DUR, EASE_BOUNCE } from "./motion";
import { StarIcon } from "./icons";

/** Estrela de 100% das conquistas: entra girando e crescendo. */
export function AchievementStar({ size = "small", label }: { size?: "small" | "big"; label: string }) {
  return (
    <motion.span
      className="ach-star"
      data-size={size}
      role="img"
      aria-label={label}
      initial={{ scale: 0.4, rotate: -72, opacity: 0 }}
      animate={{ scale: 1, rotate: 0, opacity: 1 }}
      transition={{ duration: DUR.slow, ease: EASE_BOUNCE }}
    >
      <StarIcon filled />
    </motion.span>
  );
}
