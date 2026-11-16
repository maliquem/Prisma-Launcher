import { useLayoutEffect, useRef } from "react";

/** Texto que entra subindo e desfocado quando muda (como o `swapText` do mock). */
export function SwapText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    ref.current?.animate?.(
      [
        { opacity: 0, transform: "translateY(10px)", filter: "blur(4px)" },
        { opacity: 1, transform: "none", filter: "none" },
      ],
      { duration: 380, easing: "cubic-bezier(.22,1,.36,1)" },
    );
  }, [text]);
  return (
    <b ref={ref} className={className}>
      {text}
    </b>
  );
}
