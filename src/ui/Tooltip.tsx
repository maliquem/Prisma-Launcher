import { cloneElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { DUR } from "./motion";
import "./components.css";

type TriggerProps = {
  onMouseEnter?: (e: unknown) => void;
  onMouseLeave?: (e: unknown) => void;
  onFocus?: (e: unknown) => void;
  onBlur?: (e: unknown) => void;
  "aria-describedby"?: string;
};

/** Dica que aparece depois de DUR.micro no hover ou no foco, com escala 0.98 em DUR.quick. */
export default function Tooltip({
  content,
  children,
}: {
  content: ReactNode;
  children: ReactElement<TriggerProps>;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const show = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(true), DUR.micro * 1000);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setShown(false);
  };
  const p = children.props;

  return (
    <span className="tooltip-anchor">
      {cloneElement(children, {
        "aria-describedby": shown ? id : p["aria-describedby"],
        onMouseEnter: (e) => (show(), p.onMouseEnter?.(e)),
        onMouseLeave: (e) => (hide(), p.onMouseLeave?.(e)),
        onFocus: (e) => (show(), p.onFocus?.(e)),
        onBlur: (e) => (hide(), p.onBlur?.(e)),
      })}
      <AnimatePresence>
        {shown && (
          <motion.span
            id={id}
            role="tooltip"
            className="tooltip"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: DUR.quick }}
          >
            {content}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
