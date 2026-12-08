import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useT } from "../../data/i18n";
import { useScreenMode } from "../../data/screenMode";
import { ChevronRightIcon } from "../../ui/icons";
import { useFocus, useFocusAction } from "../focus/Focus";
import { useLayer } from "../overlays/layer";
import { tvSound } from "../sounds";

/** Avisa `usePadBase()` na TV que a usuária trocou manualmente `pad_profile` ou `pad_map`. */
export const TV_PAD_MANUAL_EVENT = "prisma-tv-pad-manual";
export function notifyPadManual() {
  window.dispatchEvent(new CustomEvent(TV_PAD_MANUAL_EVENT));
}

/** Linha que faz algo ao apertar A (atualizar, ir ao desktop, abrir gaveta). */
export function ActionRow({
  label,
  hint,
  disabled,
  onPress,
}: {
  label: string;
  hint?: string;
  /** Fica focável para a dica explicar o motivo; o A não faz nada. */
  disabled?: boolean;
  onPress(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusAction(ref, (a) => {
    if (a !== "confirm") return false;
    if (disabled) {
      tvSound("error");
      return false;
    }
    onPress();
    return true;
  });
  return (
    <div
      ref={ref}
      role="button"
      aria-disabled={disabled || undefined}
      className={`tv-opt tv-act${disabled ? " off" : ""}`}
      data-f
    >
      <div>
        {label}
        {hint && <small>{hint}</small>}
      </div>
      <i aria-hidden>
        <ChevronRightIcon size="1em" />
      </i>
    </div>
  );
}

/** Seção numerada de uma tela de linhas. */
export function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="tv-sec" aria-label={title} style={{ "--k": n - 1 } as CSSProperties}>
      <div className="tv-lbl">
        <b>{String(n).padStart(2, "0")}</b>
        {title}
      </div>
      {children}
    </section>
  );
}

/** Aviso "Abra no desktop" e a linha que volta ao desktop. */
export function DesktopOnly({ what }: { what?: string }) {
  const t = useT();
  const { exit } = useScreenMode();
  return (
    <>
      <p className="tv-note">{what ? `${what}: ${t("tv.desktopOnly")}` : t("tv.desktopOnly")}</p>
      <ActionRow label={t("tv.menu.desktop")} onPress={() => void exit()} />
    </>
  );
}

/**
 * Raiz de tela de linhas: camada de foco sobre a tela de baixo (ao sair, o foco volta a quem a
 * abriu), B volta e o foco começa na primeira linha.
 */
export function useRowsScreen(root: React.RefObject<HTMLElement | null>, onBack: () => void, ready = true) {
  const focus = useFocus();
  useLayer(root, onBack);
  useEffect(() => {
    if (ready) focus.setFocus(root.current?.querySelector<HTMLElement>("[data-f]"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
}
