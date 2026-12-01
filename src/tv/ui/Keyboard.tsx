import { useRef, useState, type ReactNode } from "react";
import { useT } from "../../data/i18n";
import { ShiftIcon } from "../../ui/icons";
import { useFocusAction } from "../focus/Focus";
import { HintBar } from "./HintBar";

// Pontuação na última fileira: datas (2000-04-27) e listas separadas por vírgula.
const KEYS = "abcdefghijklmnopqrstuvwxyz0123456789-,.':&!?/".split("");

function Key({
  label,
  aria,
  wide,
  on,
  onPress,
  onErase,
}: {
  label: ReactNode;
  aria?: string;
  wide?: boolean;
  on?: boolean;
  onPress(): void;
  onErase(): void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useFocusAction(ref, (a) => {
    if (a === "confirm") onPress();
    else if (a === "details") onErase();
    else return false;
    return true;
  });
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={-1}
      aria-label={aria}
      aria-pressed={on}
      className={[wide && "wide", on && "on"].filter(Boolean).join(" ") || undefined}
      data-f
    >
      {label}
    </button>
  );
}

/** Dicas do teclado na tela: A digita, X apaga, B com o texto de quem abriu (Fechar, Cancelar). */
export function KeyboardHints({ back }: { back: string }) {
  const t = useT();
  return (
    <HintBar
      items={[
        ["confirm", t("tv.kb.type")],
        ["details", t("tv.kb.erase")],
        ["back", back],
      ]}
    />
  );
}

/** Teclado na tela para o controle: letras, números, pontuação, espaço, apagar e OK. X em qualquer tecla apaga. */
export function Keyboard({
  value,
  onChange,
  onDone,
}: {
  value: string;
  onChange(v: string): void;
  onDone(v: string): void;
}) {
  const t = useT();
  // O valor mais recente, para apertos seguidos no mesmo quadro não perderem letras.
  const cur = useRef(value);
  cur.current = value;
  const [caps, setCaps] = useState(false);
  const set = (v: string) => {
    cur.current = v;
    onChange(v);
  };
  const erase = () => set(cur.current.slice(0, -1));
  return (
    <div className="tv-kb">
      {KEYS.map((k) => (
        <Key key={k} label={k.toUpperCase()} onPress={() => set(cur.current + (caps ? k.toUpperCase() : k))} onErase={erase} />
      ))}
      <Key wide label={<ShiftIcon />} aria={t("tv.kb.shift")} on={caps} onPress={() => setCaps((c) => !c)} onErase={erase} />
      <Key wide label={t("tv.kb.space")} onPress={() => set(cur.current + " ")} onErase={erase} />
      <Key wide label={t("tv.kb.backspace")} onPress={erase} onErase={erase} />
      <Key wide label="OK" onPress={() => onDone(cur.current)} onErase={erase} />
    </div>
  );
}
