import { useRef, useState } from "react";
import { formatCount } from "../data/format";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { useDeleteSmartList } from "../data/queries";
import { useToast } from "../ui/Toast";
import Popover from "../ui/Popover";
import { CloseIcon, PencilIcon, CheckIcon, PlusIcon } from "../ui/icons";
import { useConfirm } from "./edit/ConfirmDialog";
import { ActiveFilters, FilterBar } from "./FilterBar";
import { useLibrary } from "./LibraryContext";
import { SORTS, sortValue } from "./library";

/** Chip Ordem com o menu das ordenações. */
export function SortChip() {
  const t = useT();
  const lib = useLibrary();
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLButtonElement>(null);
  const current = sortValue(lib.state.sort);
  return (
    <span className="chip-anchor">
      <button
        ref={sortRef}
        type="button"
        className="chip"
        aria-haspopup="menu"
        aria-expanded={sortOpen}
        data-open={sortOpen}
        onClick={() => setSortOpen((o) => !o)}
      >
        {t("topbar.sortLabel")} {t(`sort.${current}`)}
      </button>
      <Popover
        open={sortOpen}
        onClose={() => setSortOpen(false)}
        anchorRef={sortRef}
        placement="bottom-end"
      >
        <div className="sort-menu" role="menu" aria-label={t("topbar.sortLabel")}>
          {SORTS.map((s) => (
            <button
              key={sortValue(s)}
              type="button"
              role="menuitemradio"
              aria-checked={sortValue(s) === current}
              className="sort-item"
              onClick={() => {
                lib.setSort(s);
                setSortOpen(false);
                sortRef.current?.focus();
              }}
            >
              {t(`sort.${sortValue(s)}`)}
              {sortValue(s) === current && <CheckIcon />}
            </button>
          ))}
        </div>
      </Popover>
    </span>
  );
}

/** Dropdown Listas: o "+" de cada lista a soma ao que a Biblioteca mostra; editar reabre a busca. */
export function ListsChip() {
  const t = useT();
  const lib = useLibrary();
  const toast = useToast();
  const del = useDeleteSmartList();
  const [confirm, confirmDialog] = useConfirm();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const markedIds = lib.marked.map((l) => l.id);
  return (
    <span className="chip-anchor">
      <button
        ref={ref}
        type="button"
        className="chip"
        aria-expanded={open}
        aria-pressed={markedIds.length > 0}
        data-open={open}
        onClick={() => setOpen((o) => !o)}
      >
        {t("lists.title")}
        {markedIds.length > 0 ? ` ${markedIds.length}` : ""}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref} placement="bottom-end">
        <div className="lists-menu" role="group" aria-label={t("lists.title")}>
          {lib.lists.length === 0 && <p className="lists-empty">{t("lists.empty")}</p>}
          {lib.lists.map((l) => {
            const on = markedIds.includes(l.id);
            return (
              <div key={l.id} className="lists-row" data-on={on}>
                <button
                  type="button"
                  className="lists-toggle tx-color"
                  aria-pressed={on}
                  aria-label={t("lists.show", { name: l.name })}
                  onClick={() => lib.toggleList(l.id)}
                >
                  {on ? <CheckIcon /> : <PlusIcon />}
                </button>
                <span className="lists-name">{l.name}</span>
                <button
                  type="button"
                  className="filter-link"
                  aria-label={t("lists.edit", { name: l.name })}
                  onClick={() => {
                    setOpen(false);
                    lib.openAdvanced(l);
                  }}
                >
                  <PencilIcon />
                </button>
                <button
                  type="button"
                  className="filter-link"
                  aria-label={t("lists.delete", { name: l.name })}
                  onClick={async () => {
                    setOpen(false);
                    const ok = await confirm({
                      title: t("lists.deleteTitle", { name: l.name }),
                      message: t("lists.deleteBody"),
                      confirmLabel: t("common.delete"),
                    });
                    if (ok) del.mutate(l.id, { onError: (e) => toast.show(errorText(e, t), { tone: "error" }) });
                  }}
                >
                  <CloseIcon />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            className="filter-link"
            onClick={() => {
              setOpen(false);
              lib.openAdvanced();
            }}
          >
            {t("lists.new")}
          </button>
        </div>
      </Popover>
      {confirmDialog}
    </span>
  );
}

/**
 * Título da biblioteca com a contagem, as pílulas de filtro, o chip Ordem e a fileira dos filtros
 * ativos. `side`: versão compacta da coluna do modo Detalhe, onde a Ordem fica em cima da lista.
 */
export default function LibraryHeader({ side = false }: { side?: boolean }) {
  const t = useT();
  const lib = useLibrary();
  const Title = side ? "h2" : "h1";

  return (
    <div className={side ? "library-header library-header-side" : "library-header"}>
      {/* Na coluna do Detalhe o h1 é o nome do jogo aberto. */}
      {/* Com listas marcadas, o título são os nomes delas e a contagem é a do que se vê. */}
      <Title className="library-title">
        {lib.marked.length > 0 ? lib.marked.map((l) => l.name).join(" + ") : t("nav.library")}
        <span className="library-count">
          {t("library.count", {
            games: formatCount(
              lib.marked.length > 0 ? lib.visible.length : lib.games.filter((g) => !g.hidden).length,
            ),
          })}
        </span>
      </Title>

      <div className="chips">
        <FilterBar side={side} />
        {!side && (
          <>
            <span className="chip-spacer" />
            <ListsChip />
            <SortChip />
          </>
        )}
      </div>
      <ActiveFilters />
    </div>
  );
}
