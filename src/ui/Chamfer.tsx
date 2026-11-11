import type { HTMLAttributes } from "react";

interface Props extends HTMLAttributes<HTMLDivElement> {
  /** `lg` = 10 px (faixas, botão Jogar); `sm` = 6 px (capas, ícones). */
  size?: "lg" | "sm";
}

/** Caixa com o canto de cima à esquerda e o de baixo à direita chanfrados. */
export default function Chamfer({ size = "lg", className, ...rest }: Props) {
  return (
    <div {...rest} className={`chamfer-${size} ${className ?? ""}`.trim()} />
  );
}
