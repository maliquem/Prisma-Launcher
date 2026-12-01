import { useRef, type CSSProperties, type ReactNode } from "react";
import { useFocusAction } from "../focus/Focus";

/** Item focável da interface TV: A chama `onPress` (salvo `inert`) e, se passado, X chama `onAlt`. */
export function Press({
  as: Tag = "button",
  className,
  inert,
  onPress,
  onAlt,
  children,
  ...rest
}: {
  as?: "button" | "li";
  className?: string;
  /** Só para olhar: o foco passa, A/X não agem e a barra omite a dica. */
  inert?: boolean;
  onPress(): void;
  onAlt?(): void;
  children: ReactNode;
  role?: "button";
  "aria-label"?: string;
  /** Estado escolhido. Não vai na classe: o React a reescreveria e apagaria o `is-f` do foco. */
  "aria-pressed"?: boolean;
  "aria-disabled"?: boolean;
  style?: CSSProperties;
  [k: `data-${string}`]: string | undefined;
}) {
  const ref = useRef<HTMLButtonElement & HTMLLIElement>(null);
  useFocusAction(ref, (a) => {
    if (inert) return false;
    if (a === "confirm") onPress();
    else if (a === "details" && onAlt) onAlt();
    else return false;
    return true;
  });
  return (
    <Tag
      ref={ref}
      {...(Tag === "button" ? { type: "button" as const, tabIndex: -1 } : {})}
      className={className}
      data-f
      data-inert={inert ? "" : undefined}
      {...rest}
    >
      {children}
    </Tag>
  );
}
