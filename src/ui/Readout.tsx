import type { ReactNode } from "react";
import "./components.css";

/** Leitura em mono: rótulo apagado e valor em destaque, ex.: `METADADOS 1 281/1 284`. */
export default function Readout({
  label,
  children,
  tone,
  title,
}: {
  label?: ReactNode;
  children?: ReactNode;
  tone?: "primary" | "secondary" | "tertiary" | "dim";
  title?: string;
}) {
  return (
    <span className="readout mono tx-color" data-tone={tone} title={title}>
      {label}
      {label !== undefined && children !== undefined ? " " : null}
      {children !== undefined && <b>{children}</b>}
    </span>
  );
}
