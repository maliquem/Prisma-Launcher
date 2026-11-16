import type { ButtonHTMLAttributes, Ref } from "react";
import "./button.css";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "solid" | "outline" | "ghost" | "icon";
  size?: "md" | "sm";
  ref?: Ref<HTMLButtonElement>;
};

/** Botão em pílula da direção Noite editorial. O foco aparece por `:focus-visible`. */
export default function Button({
  variant = "solid",
  size = "md",
  className,
  ...rest
}: Props) {
  if (
    import.meta.env.DEV &&
    variant === "icon" &&
    !rest["aria-label"] &&
    !rest["aria-labelledby"]
  ) {
    console.error("Button variant=icon precisa de aria-label");
  }
  const cls = ["btn", `btn-${variant}`, size === "sm" && "btn-sm", className]
    .filter(Boolean)
    .join(" ");
  return <button type="button" {...rest} className={cls} />;
}
