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

  const move = (from: number, to: number) => {
    if (to < 0 || to >= entries.length) return; // aria-disabled nas pontas: o foco não se perde
    const next = [...entries];
    next.splice(to, 0, next.splice(from, 1)[0]);
    put(next);
  };

  return (
    <Row stack name={t(`settings.src.${kind}`)} hint={t(`settings.src.${kind}.hint`)}>
      <ol className="set-src" role="list" aria-label={t(`settings.src.${kind}`)}>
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
                onClick={() => move(i, i - 1)}
              >
                <ChevronUpIcon />
              </Button>
              <Button
                variant="icon"
                size="sm"
                aria-label={t("settings.src.down", { name })}
                aria-disabled={i === entries.length - 1 || undefined}
                onClick={() => move(i, i + 1)}
              >
                <ChevronDownIcon />
              </Button>
            </li>
          );
        })}
      </ol>
      <Button variant="outline" className="edit-btn set-src-reset" disabled={isDefault} onClick={() => save(key, "", raw)}>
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
