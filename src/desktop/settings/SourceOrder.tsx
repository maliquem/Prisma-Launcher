import { useEffect, useRef, useState } from "react";
import { useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";
import { orderKey, parseOrder, serializeOrder, SOURCE_DEFAULTS, type OrderKind } from "../../data/sourceOrder";
import Button from "../../ui/Button";
import { ChevronDownIcon, ChevronUpIcon } from "../../ui/icons";
import { Group, Row } from "./layout";
import { useSave } from "./useSave";

/** Uma lista (texto ou arte): liga/desliga e sobe/desce; grava na hora, como o resto da página. */
function OrderList({ kind }: { kind: OrderKind }) {
  const t = useT();
  const save = useSave();
  const key = orderKey(kind);
  const raw = useSetting(key, "").value;
  const entries = parseOrder(kind, raw);
  const isDefault = serializeOrder(entries) === SOURCE_DEFAULTS[kind].join(",");
  const put = (next: typeof entries) => save(key, serializeOrder(next), raw);
  const listRef = useRef<HTMLOListElement>(null);
  // Botão que recebe o foco depois de mover: o React pode tirar do DOM o <li> focado ao reordenar.
  const [moved, setMoved] = useState<{ button: string; said: string } | null>(null);
  useEffect(() => {
    if (moved) listRef.current?.querySelector<HTMLElement>(`[data-move="${moved.button}"]`)?.focus();
  }, [moved, raw]);

  const move = (from: number, to: number, button: string) => {
    if (to < 0 || to >= entries.length) return; // aria-disabled nas pontas: o foco não se perde
    const next = [...entries];
    next.splice(to, 0, next.splice(from, 1)[0]);
    put(next);
    const name = t(`settings.src.${next[to].id}`);
    setMoved({ button, said: t("settings.src.moved", { name, pos: to + 1, total: next.length }) });
  };

  return (
    <Row stack name={t(`settings.src.${kind}`)} hint={t(`settings.src.${kind}.hint`)}>
      <ol ref={listRef} className="set-src" role="list" aria-label={t(`settings.src.${kind}`)}>
        {entries.map((e, i) => {
          const name = t(`settings.src.${e.id}`);
          return (
            <li key={e.id} className="set-src-row" data-off={!e.on || undefined}>
              <label className="edit-check">
                <input
                  type="checkbox"
                  checked={e.on}
                  onChange={(ev) => put(entries.map((x) => (x.id === e.id ? { ...x, on: ev.target.checked } : x)))}
                />
                <span>{name}</span>
              </label>
              <Button
                variant="icon"
                size="sm"
                aria-label={t("settings.src.up", { name })}
                aria-disabled={i === 0 || undefined}
                data-move={`${e.id}-up`}
                onClick={() => move(i, i - 1, `${e.id}-up`)}
              >
                <ChevronUpIcon />
              </Button>
              <Button
                variant="icon"
                size="sm"
                aria-label={t("settings.src.down", { name })}
                aria-disabled={i === entries.length - 1 || undefined}
                data-move={`${e.id}-down`}
                onClick={() => move(i, i + 1, `${e.id}-down`)}
              >
                <ChevronDownIcon />
              </Button>
            </li>
          );
        })}
      </ol>
      <p className="sr-only" aria-live="polite">
        {moved?.said}
      </p>
      {/* aria-disabled, não disabled: depois do clique o botão fica inativo sem perder o foco. */}
      <Button
        variant="outline"
        className="edit-btn set-src-reset"
        aria-disabled={isDefault || undefined}
        onClick={() => !isDefault && save(key, "", raw)}
      >
        {t("settings.src.reset")}
      </Button>
    </Row>
  );
}

/** Integrações → "Fontes de metadados": qual fonte vence, em texto e em arte. */
export default function SourceOrder() {
  const t = useT();
  return (
    <Group title={t("settings.grp.sources")}>
      <OrderList kind="text" />
      <OrderList kind="art" />
    </Group>
  );
}
