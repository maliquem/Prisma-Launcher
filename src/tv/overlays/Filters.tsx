import { useRef } from "react";
import { useT } from "../../data/i18n";
import { useGroups } from "../../desktop/FilterBar";
import { useLibrary } from "../../desktop/LibraryContext";
import { SORTS, sortValue } from "../../desktop/library";
import { HintBar } from "../ui/HintBar";
import { OptionRow } from "../ui/OptionRow";
import { useLayer } from "./layer";

const pad = (n: number) => String(n).padStart(2, "0");

/** Gaveta de filtros (Y): os grupos do desktop, as listas e a ordem. A marca, X limpa, B fecha. */
export function Filters({ onClose }: { onClose(): void }) {
  const t = useT();
  const lib = useLibrary();
  const groups = useGroups();
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, onClose, (a) => {
    if (a !== "details") return false;
    lib.clearFilters();
    return true;
  });
  const marked = new Set(lib.marked.map((l) => l.id));
  let n = 0;
  return (
    <div ref={ref} className="tv-ov">
      <div className="tv-dim" />
      <div className="tv-drawer right">
        <h2>{t("filters.title")}</h2>
        <div className="tv-sub">{t("tv.filters.showing", { n: lib.visible.length, total: lib.games.length })}</div>
        <div className="tv-dbody" data-sy data-pad="80">
          <div className="tv-lbl">
            <b>{pad(++n)}</b>
            {t("tv.filters.sort")}
          </div>
          <OptionRow
            kind="cycle"
            label={t("tv.filters.sort")}
            value={sortValue(lib.state.sort)}
            options={SORTS.map((s) => ({ value: sortValue(s), label: t(`sort.${sortValue(s)}`) }))}
            onChange={(v) => lib.setSort(SORTS.find((s) => sortValue(s) === v)!)}
          />
          {groups.map((g) => (
            <div key={g.key}>
              <div className="tv-lbl">
                <b>{pad(++n)}</b>
                {g.label}
              </div>
              {g.options.map((o) => (
                <OptionRow
                  key={o.value}
                  kind="toggle"
                  label={o.label}
                  value={g.selected.includes(o.value)}
                  onChange={(on) => g.set(on ? [...g.selected, o.value] : g.selected.filter((x) => x !== o.value))}
                />
              ))}
            </div>
          ))}
          {lib.lists.length > 0 && (
            <div>
              <div className="tv-lbl">
                <b>{pad(++n)}</b>
                {t("tv.filters.lists")}
              </div>
              {lib.lists.map((l) => (
                <OptionRow key={l.id} kind="toggle" label={l.name} value={marked.has(l.id)} onChange={() => lib.toggleList(l.id)} />
              ))}
            </div>
          )}
        </div>
      </div>
      <HintBar
        items={[
          ["confirm", t("tv.select")],
          ["details", t("tv.filters.clear")],
          ["back", t("tv.close")],
        ]}
      />
    </div>
  );
}
