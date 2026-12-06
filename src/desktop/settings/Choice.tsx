import { useId, type KeyboardEvent, type ReactNode } from "react";
import Segmented from "../../ui/Segmented";
import { Row } from "./layout";

/** Grupo de opções exclusivas: rótulo visível e o segmentado em pílula; `sub` recua (depende da de cima). */
export default function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
  sub,
  stack,
  disabled,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  hint?: ReactNode;
  sub?: boolean;
  stack?: boolean;
  /** Apagada e fora do foco (a opção de cima está desligada). */
  disabled?: boolean;
}) {
  return (
    <Row name={label} nameHidden hint={hint} stack={stack} data-sub={sub || undefined} data-off={disabled || undefined} inert={disabled}>
      <Segmented label={label} value={value} options={[...options]} onChange={onChange} />
    </Row>
  );
}

/** A mesma escolha em cartões (título, texto e selo), para as decisões grandes da boas-vindas. Setas andam. */
export function ChoiceCards<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; text: ReactNode; badge?: string }[];
  onChange: (v: T) => void;
}) {
  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + options.length) % options.length;
    onChange(options[next].value);
    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  }
  return (
    <div className="choice-cards" role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          className="choice-card"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          <span className="choice-card-hd">
            <span className="choice-card-dot" aria-hidden />
            {o.label}
            {o.badge && <span className="choice-card-badge mono">{o.badge}</span>}
          </span>
          <span className="choice-card-text">{o.text}</span>
        </button>
      ))}
    </div>
  );
}

/** A mesma escolha em rádio por linha, com o caminho de cada opção em mono embaixo (pastas da boas-vindas). */
export function ChoiceRows<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; detail: string; badge?: string }[];
  onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <div className="choice-rows" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value} className="choice-row">
          <input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
          {o.badge && <span className="choice-card-badge mono">{o.badge}</span>}
          <span className="choice-row-detail mono">{o.detail}</span>
        </label>
      ))}
    </div>
  );
}
