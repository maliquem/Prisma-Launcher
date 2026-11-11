import type { CSSProperties } from "react";
import "./components.css";

/** Bloco de carregamento com brilho deslizante (nunca um spinner). */
export default function Skeleton({
  width,
  height,
  className,
  style,
}: {
  width?: number | string;
  height?: number | string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      className={`skeleton ${className ?? ""}`.trim()}
      style={{ width, height, ...style }}
      aria-hidden
    />
  );
}
