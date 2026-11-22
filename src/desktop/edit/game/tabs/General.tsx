import { useEffect } from "react";
import { useT } from "../../../../data/i18n";
import { useTags, useTerms } from "../../../../data/queries";
import type { TermField } from "../../../../data/types";
import CollectionsField from "../CollectionsField";
import DescriptionEditor from "../DescriptionEditor";
import Field from "../Field";
import ScoreField from "../ScoreField";
import TermPicker from "../TermPicker";
import { SINGLE_TERMS, TERM_FIELDS, type EditDraft } from "../useEditDraft";

function Term({ draft, field }: { draft: EditDraft; field: TermField }) {
  const t = useT();
  const all = useTerms(field);
  const label = t(`gameEdit.term.${field}`);
  const id = `ge-term-${field}`;
  const bad = draft.errors.general.includes(`terms.${field}`);
  const { reveal, setReveal } = draft;
  // O Salvar barrou aqui: rola até o campo e leva o foco (roda também ao montar, vindo de outra aba).
  useEffect(() => {
    if (reveal !== `terms.${field}`) return;
    const el = document.getElementById(id);
    el?.scrollIntoView?.({ block: "center" });
    el?.focus({ preventScroll: true });
    setReveal(null);
  }, [reveal, field, id, setReveal]);
  return (
    <Field
      label={label}
      htmlFor={id}
      draft={draft}
      path={`terms.${field}`}
      error={bad}
      message={bad ? t("gameEdit.error.singleTerm", { field: label }) : undefined}
    >
      <TermPicker
        id={id}
        label={label}
        invalid={bad}
        suggestions={all.data ?? []}
        single={SINGLE_TERMS.has(field)}
        value={draft.draft.terms[field]}
        onChange={(v) => draft.set(`terms.${field}`, v)}
      />
    </Field>
  );
}

function Text({ draft, path, label, type = "text" }: { draft: EditDraft; path: "name" | "sortName" | "releaseDate"; label: string; type?: string }) {
  const id = `ge-${path}`;
  const bad = draft.errors.general.includes(path);
  return (
    <Field label={label} htmlFor={id} draft={draft} path={path} error={bad}>
      <input
        id={id}
        type={type}
        aria-invalid={bad || undefined}
        value={draft.draft[path] ?? ""}
        placeholder={path === "sortName" ? (draft.draft.name ?? "") : undefined}
        onChange={(e) => draft.set(path, e.target.value)}
      />
    </Field>
  );
}

export default function General({ draft, onError }: { draft: EditDraft; onError(e: unknown): void }) {
  const t = useT();
  const tags = useTags();
  const d = draft.draft;
  // A fonte (Metacritic ou IGDB) só vale enquanto a nota é a que veio dela.
  const critic = draft.edit.general;
  const criticNote =
    critic.criticSource && d.criticScore !== null && d.criticScore === critic.criticScore.source
      ? t("gameEdit.criticSourceNote", { source: t(`gameEdit.criticSource.${critic.criticSource}`) })
      : null;
  const score = (path: "userScore" | "criticScore" | "communityScore", hint?: string | null) => {
    const id = `ge-${path}`;
    const label = t(`gameEdit.${path}`);
    const bad = draft.errors.general.includes(path);
    return (
      <Field label={label} htmlFor={id} draft={draft} path={path} error={bad} hint={hint}>
        <ScoreField id={id} label={label} value={d[path]} invalid={bad} onChange={(v) => draft.set(path, v)} />
      </Field>
    );
  };

  return (
    <div className="ge-grid">
      <Text draft={draft} path="name" label={t("edit.name")} />
      <Text draft={draft} path="sortName" label={t("gameEdit.sortName")} />
      <Text draft={draft} path="releaseDate" label={t("gameEdit.releaseDate")} type="date" />
      {TERM_FIELDS.map((f) => (
        <Term key={f} draft={draft} field={f} />
      ))}
      <div className="ge-scores ge-wide">
        {score("userScore")}
        {score("criticScore", criticNote)}
        {score("communityScore")}
      </div>
      <Field label={t("edit.tags")} htmlFor="ge-tags" wide>
        <TermPicker
          id="ge-tags"
          label={t("edit.tags")}
          suggestions={tags.data ?? []}
          value={d.tags}
          onChange={(v) => draft.set("tags", v)}
        />
      </Field>
      <div className="ge-wide">
        <CollectionsField value={d.collections} onChange={(v) => draft.set("collections", v)} onError={onError} />
      </div>
      <Field label={t("gameEdit.description")} htmlFor="ge-description" draft={draft} path="description" wide>
        <DescriptionEditor
          id="ge-description"
          label={t("gameEdit.description")}
          value={d.description ?? ""}
          onChange={(v) => draft.set("description", v)}
        />
      </Field>
    </div>
  );
}
