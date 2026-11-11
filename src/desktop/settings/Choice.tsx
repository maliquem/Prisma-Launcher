import { useId, type ReactNode } from "react";

/** Grupo de opções exclusivas (botões segmentados). */
export default function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="set-field">
      <span className="set-label mono" id={id}>
        {label}
      </span>
      <div className="segmented mono" role="group" aria-labelledby={id}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className="tx-color"
            aria-pressed={value === o.value}
            data-active={value === o.value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
      {hint && <p className="set-hint">{hint}</p>}
    </div>
  );
}
