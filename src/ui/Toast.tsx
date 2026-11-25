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
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import Button from "./Button";
import { AlertIcon, CloseIcon, InfoIcon } from "./icons";
import { DUR, EASE_SMOOTH } from "./motion";
import "./components.css";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  tone?: "info" | "error";
  /** Milissegundos até sumir; 0 fixa o aviso até a usuária fechar. Erro fica até fechar. */
  duration?: number;
  /** Um botão no aviso ("Desfazer", "Tentar de novo"); clicar também fecha o aviso. */
  action?: ToastAction;
}

interface ToastItem {
  id: number;
  message: string;
  tone: "info" | "error";
  action?: ToastAction;
}

interface Timer {
  handle?: ReturnType<typeof setTimeout>;
  end: number;
  left: number;
}

interface ToastApi {
  /** Mostra um aviso. Devolve uma função que o fecha. */
  show: (message: string, opts?: ToastOptions) => () => void;
}

const ToastContext = createContext<ToastApi>({ show: () => () => {} });

export function useToast(): ToastApi {
  return useContext(ToastContext);
}

/** Para `.catch(fail)`: mostra a falha como aviso de erro em vez de engolir (guia 1.5.2). */
export function useErrorToast(): (e: unknown) => void {
  const { show } = useToast();
  const t = useT();
  return useCallback((e: unknown) => void show(errorText(e, t), { tone: "error" }), [show, t]);
}

/** Avisos na tela ao mesmo tempo. */
export const MAX_TOASTS = 4;

/** `onError`: chamado a cada aviso de erro (a tela cheia toca o som dele). */
export function ToastProvider({ children, onError }: { children: ReactNode; onError?: () => void }) {
  const t = useT();
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, Timer>());
  const paused = useRef(false);

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer?.handle !== undefined) clearTimeout(timer.handle);
    timers.current.delete(id);
    setItems((xs) => xs.filter((x) => x.id !== id));
  }, []);

  const arm = useCallback(
    (id: number, timer: Timer) => {
      timer.end = Date.now() + timer.left;
      timer.handle = setTimeout(() => dismiss(id), timer.left);
    },
    [dismiss],
  );

  const show = useCallback(
    (message: string, opts: ToastOptions = {}) => {
      const id = nextId.current++;
      const tone = opts.tone ?? "info";
      if (tone === "error") onError?.();
      // Erro fica até fechar, então a pilha tem teto: o mais antigo sai (o timer dele só encontra nada).
      setItems((xs) => [...xs, { id, message, tone, action: opts.action }].slice(-MAX_TOASTS));
      // Erro não some sozinho (guia 1.8.9); aviso com ação dá mais tempo para clicar.
      const duration = opts.duration ?? (tone === "error" ? 0 : opts.action ? 10000 : 5000);
      if (duration > 0) {
        const timer: Timer = { end: 0, left: duration };
        timers.current.set(id, timer);
        if (!paused.current) arm(id, timer);
      }
      return () => dismiss(id);
    },
    [arm, dismiss, onError],
  );

  // Com o ponteiro ou o foco nos avisos, o tempo para (guia 1.5.5).
  const pause = useCallback(() => {
    if (paused.current) return;
    paused.current = true;
    timers.current.forEach((timer) => {
      if (timer.handle === undefined) return;
      clearTimeout(timer.handle);
      timer.handle = undefined;
      timer.left = Math.max(1000, timer.end - Date.now());
    });
  }, []);
  const resume = useCallback(() => {
    if (!paused.current) return;
    paused.current = false;
    timers.current.forEach((timer, id) => arm(id, timer));
  }, [arm]);

  useEffect(() => {
    const pending = timers.current;
    return () =>
      pending.forEach((timer) => {
        if (timer.handle !== undefined) clearTimeout(timer.handle);
      });
  }, []);

  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="toasts"
        role="status"
        aria-live="polite"
        onMouseEnter={pause}
        onMouseLeave={resume}
        onFocus={pause}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) resume();
        }}
      >
        <AnimatePresence initial={false}>
          {items.map((x) => (
            <motion.div
              key={x.id}
              layout
              className="toast"
              data-tone={x.tone}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
              exit={{ opacity: 0, transition: { duration: DUR.medium, ease: EASE_SMOOTH } }}
              aria-live={x.tone === "error" ? "assertive" : undefined}
            >
              <span className="toast-icon">{x.tone === "error" ? <AlertIcon /> : <InfoIcon />}</span>
              <span className="toast-msg">
                {x.tone === "error" && <span className="sr-only">{t("toast.error")} </span>}
                {x.message}
              </span>
              {x.action && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="toast-action"
                  onClick={() => {
                    x.action?.onClick();
                    dismiss(x.id);
                  }}
                >
                  {x.action.label}
                </Button>
              )}
              <Button variant="icon" size="sm" aria-label={t("common.close")} onClick={() => dismiss(x.id)}>
                <CloseIcon />
              </Button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
