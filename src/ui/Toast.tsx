import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { useT } from "../data/i18n";
import Button from "./Button";
import { DUR, EASE_SMOOTH } from "./motion";
import "./components.css";

export interface ToastOptions {
  tone?: "info" | "error";
  /** Milissegundos até sumir; 0 fixa o aviso até a usuária fechar. */
  duration?: number;
}

interface ToastItem {
  id: number;
  message: string;
  tone: "info" | "error";
}

interface ToastApi {
  /** Mostra um aviso. Devolve uma função que o fecha. */
  show: (message: string, opts?: ToastOptions) => () => void;
}

const ToastContext = createContext<ToastApi>({ show: () => () => {} });

export function useToast(): ToastApi {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) clearTimeout(timer);
    timers.current.delete(id);
    setItems((xs) => xs.filter((x) => x.id !== id));
  }, []);

  const show = useCallback(
    (message: string, opts: ToastOptions = {}) => {
      const id = nextId.current++;
      const tone = opts.tone ?? "info";
      setItems((xs) => [...xs, { id, message, tone }]);
      const duration = opts.duration ?? (tone === "error" ? 8000 : 5000);
      if (duration > 0) {
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), duration),
        );
      }
      return () => dismiss(id);
    },
    [dismiss],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        <AnimatePresence initial={false}>
          {items.map((x) => (
            <motion.div
              key={x.id}
              layout
              className="toast"
              data-tone={x.tone}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
              exit={{ opacity: 0, transition: { duration: DUR.medium, ease: "easeOut" } }}
            >
              <span>{x.message}</span>
              <Button variant="icon" size="sm" aria-label={t("common.close")} onClick={() => dismiss(x.id)}>
                ✕
              </Button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
