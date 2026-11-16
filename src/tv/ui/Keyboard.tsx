import { useRef, useState } from "react";
import { useT } from "../../data/i18n";
import { useFocusAction } from "../focus/Focus";

// Pontuação na última fileira: datas (2000-04-27) e listas separadas por vírgula.
const KEYS = "abcdefghijklmnopqrstuvwxyz0123456789-,.':&!?/".split("");

function Key({ label, aria, wide, on, onPress }: { label: string; aria?: string; wide?: boolean; on?: boolean; onPress(): void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useFocusAction(ref, (a) => {
    if (a !== "confirm") return false;
    onPress();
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
      onClick={onPress}
    >
      {label}
    </button>
  );
}

/** Teclado na tela para o controle: letras, números, pontuação, espaço, apagar e OK. */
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
  return (
    <div className="tv-kb">
      {KEYS.map((k) => (
        <Key key={k} label={k.toUpperCase()} onPress={() => set(cur.current + (caps ? k.toUpperCase() : k))} />
      ))}
      <Key wide label="⇧" aria={t("tv.kb.shift")} on={caps} onPress={() => setCaps((c) => !c)} />
      <Key wide label={t("tv.kb.space")} onPress={() => set(cur.current + " ")} />
      <Key wide label={t("tv.kb.backspace")} onPress={() => set(cur.current.slice(0, -1))} />
      <Key wide label="OK" onPress={() => onDone(cur.current)} />
    </div>
  );
}
