import type { ReactNode } from "react";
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
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  hint?: ReactNode;
  sub?: boolean;
}) {
  return (
    <Row name={label} nameHidden hint={hint} data-sub={sub || undefined}>
      <Segmented label={label} value={value} options={[...options]} onChange={onChange} />
    </Row>
  );
}
