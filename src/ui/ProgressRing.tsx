import type { CSSProperties } from "react";

const R = 14;
/** Circunferência do anel, para o `stroke-dashoffset`. */
export const RING_C = 2 * Math.PI * R;

/** Anel de progresso (0 a 1) na primária; preenche de 0 até o valor em --duration-very-slow. */
export default function ProgressRing({ value }: { value: number }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <svg className="ring" width="36" height="36" viewBox="0 0 36 36" aria-hidden>
      <circle className="ring-track" cx="18" cy="18" r={R} />
      <circle
        className="ring-fill"
        cx="18"
        cy="18"
        r={R}
        style={{ strokeDasharray: RING_C, strokeDashoffset: RING_C * (1 - v), "--ring-c": RING_C } as CSSProperties}
      />
    </svg>
  );
}
