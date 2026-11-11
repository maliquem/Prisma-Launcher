import { useState, type ButtonHTMLAttributes, type FocusEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import "./components.css";

/**
 * Cantoneiras (quatro cantos em L) na cor primária: o sinal único de seleção e foco.
 * Posiciona-se absolutamente; o pai precisa ser `position: relative`.
 * Aparecem com mola curta (até 200 ms), escala 0,96 a 1; com movimento reduzido, direto.
 */
export default function Corners({ size = 10 }: { size?: number }) {
  const reduce = useReducedMotion();
  const style = { "--corner-size": `${size}px` } as React.CSSProperties;
  const parts = (
    <>
      <i />
      <i />
      <i />
      <i />
    </>
  );
  if (reduce) {
    return (
      <span className="corners" data-testid="corners" style={style} aria-hidden>
        {parts}
      </span>
    );
  }
  return (
    <motion.span
      className="corners"
      data-testid="corners"
      style={style}
      aria-hidden
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", duration: 0.2, bounce: 0.25 }}
    >
      {parts}
    </motion.span>
  );
}

/** Foco do teclado (`:focus-visible`). Onde o navegador não sabe, conta todo foco. */
export function isKeyboardFocus(e: FocusEvent<Element>): boolean {
  try {
    return e.target.matches(":focus-visible");
  } catch {
    return true;
  }
}

/** Botão que mostra as cantoneiras quando recebe foco do teclado. */
export function CornerButton({
  children,
  className,
  onFocus,
  onBlur,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  const [focused, setFocused] = useState(false);
  return (
    <button
      type="button"
      {...rest}
      className={`corner-button ${className ?? ""}`}
      onFocus={(e) => {
        setFocused(isKeyboardFocus(e));
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
    >
      {children}
      {focused && <Corners size={6} />}
    </button>
  );
}
