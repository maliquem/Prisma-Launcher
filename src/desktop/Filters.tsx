import type { ReactNode } from "react";
import { formatCount } from "../data/format";
import { useT } from "../data/i18n";
import { useCollections } from "../data/queries";
import { CornerButton } from "../ui/Corners";
import { useLibrary } from "./LibraryContext";
import { activeFilterCount, SOURCES } from "./library";

function Row({
  label,
  count,
  active,
  dot,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  dot?: boolean;
  onClick: () => void;
}) {
  return (
    <CornerButton
      className="filter-row mono tx-color"
      aria-pressed={active}
      data-active={active}
      onClick={onClick}
    >
      <span className="filter-name">
        {dot && <i className="filter-dot" aria-hidden />}
        {label}
      </span>
      <span className="filter-count">{formatCount(count)}</span>
    </CornerButton>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="filter-group">
      <h3 className="mono">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Painel de filtros. Na Grade é uma coluna de 150 px; no Detalhe, o mesmo
 * componente abre como painel suspenso sobre a lista (`variant="popover"`).
 */
export default function Filters({
  variant,
}: {
  variant: "column" | "popover";
}) {
  const t = useT();
  const lib = useLibrary();
  const collections = useCollections().data ?? [];
  const { counts, state } = lib;
  const f = state.filters;
  const tags = Object.keys(counts.tags).sort((a, b) => a.localeCompare(b));

  return (
    <aside
      className="filters"
      data-variant={variant}
      aria-label={t("filters.title")}
    >
      <Group title={t("filters.source")}>
        {SOURCES.map((s) => (
          <Row
            key={s}
            label={t(`source.${s}`)}
            count={counts.sources[s]}
            active={f.sources.includes(s)}
            onClick={() => lib.toggleSource(s)}
          />
        ))}
      </Group>

      <Group title={t("filters.state")}>
        <Row
          label={t("filters.installed")}
          count={counts.installed}
          active={f.installed}
          onClick={() => lib.toggleFlag("installed")}
        />
        <Row
          label={t("filters.favorites")}
          count={counts.favorites}
          active={f.favorites}
          onClick={() => lib.toggleFlag("favorites")}
        />
        <Row
          label={t("filters.hidden")}
          count={counts.hidden}
          active={f.hidden}
          onClick={() => lib.toggleFlag("hidden")}
        />
      </Group>

      {tags.length > 0 && (
        <Group title={t("filters.tags")}>
          {tags.map((tag) => (
            <Row
              key={tag}
              label={tag}
              count={counts.tags[tag]}
              active={f.tags.includes(tag)}
              onClick={() => lib.toggleTag(tag)}
            />
          ))}
        </Group>
      )}

      {collections.length > 0 && (
        <Group title={t("filters.collections")}>
          {collections.map((c) => (
            <Row
              key={c.id}
              label={c.name}
              count={counts.collections[c.id] ?? 0}
              active={f.collections.includes(c.id)}
              onClick={() => lib.toggleCollection(c.id)}
            />
          ))}
        </Group>
      )}

      <Group title={t("filters.attention")}>
        <Row
          label={t("filters.needsConfirm")}
          count={counts.needsConfirm}
          active={f.needsConfirm}
          dot
          onClick={() => lib.toggleFlag("needsConfirm")}
        />
      </Group>

      {activeFilterCount(f) > 0 && (
        <CornerButton className="filter-clear mono" onClick={lib.clearFilters}>
          {t("filters.clear")}
        </CornerButton>
      )}
    </aside>
  );
}
