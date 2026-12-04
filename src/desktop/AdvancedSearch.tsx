import { useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { formatCount } from "../data/format";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { useSaveSmartList } from "../data/queries";
import AnimatedNumber from "../ui/AnimatedNumber";
import Button from "../ui/Button";
import Popover from "../ui/Popover";
import { modalOpen } from "../ui/focusTrap";
import Segmented from "../ui/Segmented";
import { useToast } from "../ui/Toast";
import FilterMenu from "./FilterMenu";
import { useGroups } from "./FilterBar";
import { useLibrary, useLibrarySearch } from "./LibraryContext";
import { filtersToRules, parseSort, sortValue, type Filters, type Range } from "./library";
import { ArrowLeftIcon } from "../ui/icons";

type Show = "all" | "installed" | "favorites";
const ORDERS = ["last_played_desc", "playtime_desc", "added_desc", "name_asc"] as const;
const SWITCHES = ["installed", "showHidden", "needsConfirm", "played"] as const;

const num = (s: string) => (s.trim() === "" || Number.isNaN(Number(s)) ? null : Number(s));
const str = (n: number | null) => (n === null ? "" : String(n));

/** Duas caixas "de" e "até" de uma faixa. */
function RangeFields({ label, value, onChange }: { label: string; value: Range; onChange: (r: Range) => void }) {
  const t = useT();
  return (
    <fieldset className="adv-range">
      <legend>{label}</legend>
      {([0, 1] as const).map((i) => (
        <input
          key={i}
          className="field field-num"
          type="number"
          min={0}
          aria-label={`${label} ${t(i === 0 ? "advanced.min" : "advanced.max")}`}
          placeholder={t(i === 0 ? "advanced.min" : "advanced.max")}
          value={str(value[i])}
          onChange={(e) => onChange(i === 0 ? [num(e.target.value), value[1]] : [value[0], num(e.target.value)])}
        />
      ))}
    </fieldset>
  );
}

/**
 * Cabeçalho da tela Busca avançada (Plano 6 D): campo grande, Mostrar e Ordem, as pílulas de
 * grupo, as chaves, "Mais filtros", a contagem e "Salvar como lista". A grade de baixo é a
 * mesma da Biblioteca, sobre os mesmos filtros.
 */
export default function AdvancedSearch() {
  const t = useT();
  const lib = useLibrary();
  const [search, setSearch] = useLibrarySearch();
  const toast = useToast();
  const qc = useQueryClient();
  const saveList = useSaveSmartList();
  const f = lib.state.filters;
  const editing = lib.lists.find((l) => l.id === lib.state.editingList) ?? null;
  const patch = (p: Partial<Filters>) => lib.patchFilters((x) => ({ ...x, ...p }));
  const groups = useGroups().filter((g) => g.key !== "state");

  const moreRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState(editing?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);

  const show: Show = f.favorites ? "favorites" : f.installed ? "installed" : "all";
  const count = lib.visible.length;
  const moreOn = [f.playtime[0], f.playtime[1], f.year[0], f.year[1], f.playedWithinDays].some((x) => x !== null);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    const rules = JSON.stringify(filtersToRules(search, f));
    try {
      setBusy(true);
      const id = await saveList.mutateAsync({ id: editing?.id ?? null, name, rules, sort: sortValue(lib.state.sort) });
      toast.show(t("advanced.saved", { name: name.trim() }));
      lib.closeAdvanced(id);
    } catch (err) {
      toast.show(errorText(err), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  /** Copia os jogos de agora para uma coleção comum, que não muda mais sozinha. */
  async function onFreeze() {
    if (!name.trim() || busy) return;
    let id: number | null = null;
    try {
      setBusy(true);
      setCopied(0);
      id = await api.createCollection(name.trim());
      for (const [i, g] of lib.visible.entries()) {
        await api.addToCollection(id, g.id);
        setCopied(i + 1);
      }
      toast.show(t("advanced.frozen", { name: name.trim(), games: formatCount(count) }));
      setSaveOpen(false);
    } catch (err) {
      // Não deixa meia coleção para trás.
      if (id !== null) await api.deleteCollection(id).catch(() => {});
      toast.show(errorText(err), { tone: "error" });
    } finally {
      setBusy(false);
      setCopied(null);
      void qc.invalidateQueries({ queryKey: keys.collections });
      void qc.invalidateQueries({ queryKey: keys.games });
    }
  }

  return (
    <div
      className="library-header adv"
      onKeyDown={(e) => {
        // Esc sai da Busca avançada; com um menu aberto, o Esc fecha só o menu.
        if (e.key !== "Escape" || moreOpen || saveOpen || modalOpen()) return;
        e.preventDefault();
        lib.closeAdvanced();
      }}
    >
      <div className="adv-top">
        <button type="button" className="filter-link" onClick={() => lib.closeAdvanced()}>
          <ArrowLeftIcon /> {t("page.back")}
        </button>
        <h1 className="adv-title">{editing ? editing.name : t("advanced.title")}</h1>
      </div>
      <input
        className="adv-search"
        type="search"
        autoFocus
        spellCheck={false}
        aria-label={t("advanced.title")}
        placeholder={t("advanced.placeholder")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <div className="adv-row">
        <Segmented<Show>
          label={t("advanced.show")}
          value={show}
          onChange={(v) => patch({ installed: v === "installed", favorites: v === "favorites" })}
          options={(["all", "installed", "favorites"] as const).map((v) => ({ value: v, label: t(`advanced.show_${v}`) }))}
        />
        <Segmented<string>
          label={t("advanced.order")}
          value={sortValue(lib.state.sort)}
          onChange={(v) => lib.setSort(parseSort(v), false)}
          options={ORDERS.map((v) => ({ value: v, label: t(`advanced.sort_${v}`) }))}
        />
      </div>

      <div className="adv-row">
        {groups.map(({ key, set, ...g }) => (
          <FilterMenu key={key} {...g} onChange={set} />
        ))}
      </div>

      <div className="adv-row">
        {SWITCHES.map((k) => (
          <button
            key={k}
            type="button"
            role="switch"
            aria-checked={f[k]}
            className="chip adv-switch"
            onClick={() => patch({ [k]: !f[k] })}
          >
            <span className="adv-knob" aria-hidden />
            {t(`advanced.${k}`)}
          </button>
        ))}
        <span className="chip-anchor">
          <button
            ref={moreRef}
            type="button"
            className="chip"
            aria-expanded={moreOpen}
            aria-pressed={moreOn}
            data-open={moreOpen}
            onClick={() => setMoreOpen((o) => !o)}
          >
            {t("advanced.more")}
          </button>
          <Popover open={moreOpen} onClose={() => setMoreOpen(false)} anchorRef={moreRef}>
            <div className="adv-more">
              <RangeFields label={t("advanced.playtime")} value={f.playtime} onChange={(playtime) => patch({ playtime })} />
              <RangeFields label={t("advanced.year")} value={f.year} onChange={(year) => patch({ year })} />
              <label className="adv-range">
                <span>{t("advanced.playedWithin")}</span>
                <input
                  className="field field-num"
                  type="number"
                  min={1}
                  value={str(f.playedWithinDays)}
                  onChange={(e) => patch({ playedWithinDays: num(e.target.value) })}
                />
              </label>
            </div>
          </Popover>
        </span>
      </div>

      <div className="adv-count">
        <span aria-live="polite">
          <AnimatedNumber value={count} format={formatCount} /> {t("advanced.games")}
        </span>
        <span className="chip-anchor">
          <Button ref={saveRef} size="sm" aria-expanded={saveOpen} onClick={() => setSaveOpen((o) => !o)}>
            {t(editing ? "advanced.update" : "advanced.save")}
          </Button>
          <Popover open={saveOpen} onClose={() => setSaveOpen(false)} anchorRef={saveRef} placement="bottom-end">
            <form className="adv-save" onSubmit={onSave}>
              <label>
                <span>{t("advanced.name")}</span>
                <input className="field" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <p className="adv-hint" role="status">
                {copied !== null
                  ? t("advanced.freezing", { done: formatCount(copied), total: formatCount(count) })
                  : `${t("topbar.sortLabel")} ${t(`sort.${sortValue(lib.state.sort)}`)}`}
              </p>
              <div className="adv-actions">
                <Button type="button" variant="ghost" size="sm" disabled={!name.trim() || busy} onClick={onFreeze}>
                  {t("advanced.freeze")}
                </Button>
                <Button type="submit" size="sm" disabled={!name.trim() || busy}>
                  {t("advanced.saveOk")}
                </Button>
              </div>
            </form>
          </Popover>
        </span>
      </div>
    </div>
  );
}
