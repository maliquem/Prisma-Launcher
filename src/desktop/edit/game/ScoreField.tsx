/** Nota de 0 a 100; vazio é sem nota. */
export default function ScoreField({
  id,
  value,
  onChange,
  invalid,
  label,
}: {
  id: string;
  value: number | null;
  onChange(v: number | null): void;
  invalid?: boolean;
  label: string;
}) {
  return (
    <input
      id={id}
      type="number"
      min={0}
      max={100}
      step={1}
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}
