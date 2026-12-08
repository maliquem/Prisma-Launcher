import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useT } from "../../../data/i18n";
import { useMetadataPreview, useSetting } from "../../../data/queries";
import { isSourceSkipped, orderKey } from "../../../data/sourceOrder";
import type { ArtKind, Link, MetadataSource, PreviewRow } from "../../../data/types";
import Button from "../../../ui/Button";
import { useFocusTrap } from "../../../ui/focusTrap";
import CandidatesDialog from "../CandidatesDialog";
import { DUR, EASE_SMOOTH } from "../../../ui/motion";
import type { DraftPath, EditDraft } from "./useEditDraft";

const ALL: MetadataSource[] = ["steam", "steamgriddb", "igdb"];

function label(t: ReturnType<typeof useT>, field: string) {
  if (field.startsWith("terms.")) return t(`gameEdit.term.${field.slice(6)}`);
  if (field.startsWith("art.")) return t(`gameEdit.media.${field.slice(4)}`);
  if (field === "links") return t("gameEdit.tab.links");
  if (field === "name") return t("edit.name");
  return t(`gameEdit.${field}`);
}

/** Links chegam como JSON; na tabela, só os nomes. */
function show(field: string, v: string | null) {
  if (v === null || field !== "links") return v;
  try {
    return (JSON.parse(v) as Link[]).map((l) => l.name).join(", ");
  } catch {
    return v;
  }
}

/** O valor de uma linha no formato do rascunho. */
function value(row: PreviewRow): unknown {
  if (row.field.startsWith("terms.")) return row.incoming.split(",").map((s) => s.trim()).filter(Boolean);
  if (row.field === "links") {
    try {
      return JSON.parse(row.incoming) as Link[];
    } catch {
      return undefined; // JSON quebrado da fonte: os links do rascunho ficam como estão.
    }
  }
  if (row.field === "criticScore" || row.field === "communityScore") return Number(row.incoming);
  return row.incoming;
}

/** "Baixar metadados": busca nas fontes e leva as linhas marcadas para o rascunho (spec 5B §7). */
export default function MetadataDownload({
  id,
  draft,
  steam,
  onArts,
  onClose,
  auto,
}: {
  id: number;
  draft: EditDraft;
  steam: boolean;
  /** Artes escolhidas: baixadas e aplicadas na hora, sem esperar o Salvar. */
  onArts(arts: [ArtKind, string][]): void;
  onClose(): void;
  /** Vindo do menu de botão direito: busca ao abrir; com `all`, marca todas as linhas. */
  auto?: "missing" | "all";
}) {
  const t = useT();
  const preview = useMetadataPreview();
  const textOrder = useSetting(orderKey("text"), "");
  const artOrder = useSetting(orderKey("art"), "");
  const ordersReady = !textOrder.isPending && !artOrder.isPending;
  const offered = ALL.filter((s) => s !== "steam" || steam);
  const defaultSources = offered.filter((s) => !isSourceSkipped(s, textOrder.value, artOrder.value));
  const [pickedSources, setPickedSources] = useState<MetadataSource[] | null>(null);
  const sources = pickedSources ?? defaultSources;
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [error, setError] = useState(false);
  // Fonte sem candidato certo: a escolha volta para cá e a prévia é refeita com ela.
  const [need, setNeed] = useState<MetadataSource[]>([]);
  const [picks, setPicks] = useState<Partial<Record<MetadataSource, string>>>({});
  const markAll = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useFocusTrap(boxRef);

  function fetch(all = false, chosen = picks, list = sources) {
    setError(false);
    markAll.current = all;
    preview.mutate(
      { id, sources: list, picks: chosen },
      {
        onSuccess: (p) => {
          setRows(all ? p.rows.map((r) => ({ ...r, checked: true })) : p.rows);
          setNeed(p.needsCandidate);
        },
        onError: () => setError(true),
      },
    );
  }

  const started = useRef(false);
  useEffect(() => {
    if (!auto || !ordersReady || started.current) return;
    started.current = true;
    if (defaultSources.length > 0) fetch(auto === "all", picks, defaultSources);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, ordersReady]);

  function apply() {
    const values: Partial<Record<DraftPath, unknown>> = {};
    const arts: [ArtKind, string][] = [];
    for (const r of rows ?? []) {
      if (!r.checked) continue;
      if (r.field.startsWith("art.")) arts.push([r.field.slice(4) as ArtKind, r.incoming]);
      else {
        const v = value(r);
        if (v !== undefined) values[r.field as DraftPath] = v;
      }
    }
    draft.merge(values);
    if (arts.length > 0) onArts(arts);
    onClose();
  }

  const toggle = (i: number) => setRows((rs) => rs && rs.map((r, j) => (j === i ? { ...r, checked: !r.checked } : r)));

  return (
    <motion.div
      className="ge-confirm"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: DUR.quick } }}
      exit={{ opacity: 0, transition: { duration: DUR.quick } }}
    >
      <div
        className="ge-confirm-box ge-meta"
        role="dialog"
        aria-modal="true"
        aria-label={t("gameEdit.meta.title")}
        tabIndex={-1}
        ref={(el) => {
          boxRef.current = el;
          if (el && !el.contains(document.activeElement)) el.querySelector<HTMLElement>("input, button")?.focus();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && need.length === 0) {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <p>{t("gameEdit.meta.title")}</p>
        <div className="edit-inline">
          {offered.map((s) => (
            <label key={s} className="edit-check">
              <input
                type="checkbox"
                checked={sources.includes(s)}
                onChange={(e) =>
                  setPickedSources((cur) => {
                    const base = cur ?? defaultSources;
                    return e.target.checked ? [...base, s] : base.filter((x) => x !== s);
                  })
                }
              />
              <span>{t(`provider.${s}`)}</span>
            </label>
          ))}
          <span className="ge-bar-gap" />
          <Button variant="outline" className="edit-btn" disabled={preview.isPending || sources.length === 0} onClick={() => fetch()}>
            {preview.isPending ? t("gameEdit.meta.fetching") : t("gameEdit.meta.fetch")}
          </Button>
        </div>
        {error && (
          <p className="dialog-error" role="alert">
            {t("gameEdit.meta.error")}
          </p>
        )}
        <AnimatePresence>
          {rows && (
            <motion.div
              key="rows"
              className="ge-meta-rows"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
            >
              {rows.length === 0 ? (
                <p className="dialog-note">{t("gameEdit.meta.empty")}</p>
              ) : (
                <table className="ge-meta-table">
                  <thead>
                    <tr>
                      <th />
                      <th className="mono">{t("gameEdit.meta.field")}</th>
                      <th className="mono">{t("gameEdit.meta.current")}</th>
                      <th className="mono">{t("gameEdit.meta.incoming")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => {
                      const name = `${label(t, r.field)} (${t(`provider.${r.source}`)})`;
                      return (
                        <tr key={`${r.source}:${r.field}`}>
                          <td>
                            <input type="checkbox" aria-label={name} checked={r.checked} onChange={() => toggle(i)} />
                          </td>
                          <td>{name}</td>
                          <td className="ge-meta-val">{show(r.field, r.current) ?? "—"}</td>
                          <td className="ge-meta-val">{show(r.field, r.incoming)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        <div className="edit-inline">
          <span className="ge-bar-gap" />
          <Button variant="outline" className="edit-btn" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button className="edit-btn edit-primary" disabled={!rows?.some((r) => r.checked)} onClick={apply}>
            {t("gameEdit.meta.apply")}
          </Button>
        </div>
      </div>
      {need.length > 0 && (
        <CandidatesDialog
          id={id}
          providers={need}
          onPick={(c) => {
            const next = { ...picks, [c.provider as MetadataSource]: c.providerId };
            setPicks(next);
            setNeed([]);
            fetch(markAll.current, next);
          }}
          onClose={() => setNeed([])}
        />
      )}
    </motion.div>
  );
}
