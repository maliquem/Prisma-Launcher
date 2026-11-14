import type { ReactNode } from "react";
import Segmented from "../../ui/Segmented";

/** Grupo de opções exclusivas: rótulo visível e o segmentado em pílula. */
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
  return (
    <div className="set-field">
      <span className="set-label mono" aria-hidden>
        {label}
      </span>
      <Segmented label={label} value={value} options={[...options]} onChange={onChange} />
      {hint && <p className="set-hint">{hint}</p>}
    </div>
  );
}
