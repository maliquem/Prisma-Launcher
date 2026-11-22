import { useMemo, useState } from "react";
import type {
  Action,
  Companion,
  FieldValue,
  GameEdit,
  GameEditPatch,
  LaunchSpec,
  Link,
  Script,
  Stage,
  TermField,
} from "../../../data/types";
import { sanitizeHtml } from "./sanitize";

export type TabId = "general" | "advanced" | "media" | "links" | "install" | "stores" | "actions" | "scripts" | "achievements";
export const TABS: TabId[] = ["general", "advanced", "media", "links", "install", "stores", "actions", "scripts", "achievements"];

export const TERM_FIELDS: TermField[] = [
  "platform",
  "series",
  "age_rating",
  "genres",
  "region",
  "developers",
  "origin",
  "publishers",
  "completion",
  "categories",
  "features",
];
/** Listas de um valor: escolher troca em vez de somar. */
export const SINGLE_TERMS = new Set<TermField>(["platform", "series", "age_rating", "region", "origin", "completion"]);

/** Campos com valor da fonte e edição: têm "Voltar ao original" e `null` no patch. */
const OVERRIDABLE = {
  name: (e: GameEdit) => e.general.name,
  sortName: (e: GameEdit) => e.general.sortName,
  releaseDate: (e: GameEdit) => e.general.releaseDate,
  description: (e: GameEdit) => e.general.description,
  userScore: (e: GameEdit) => e.general.userScore,
  criticScore: (e: GameEdit) => e.general.criticScore,
  communityScore: (e: GameEdit) => e.general.communityScore,
  version: (e: GameEdit) => e.advanced.version,
  notes: (e: GameEdit) => e.advanced.notes,
  manual: (e: GameEdit) => e.advanced.manual,
  playtimeSecs: (e: GameEdit) => e.advanced.playtimeSecs,
  sessionCount: (e: GameEdit) => e.advanced.sessionCount,
  lastPlayed: (e: GameEdit) => e.advanced.lastPlayed,
  addedAt: (e: GameEdit) => e.advanced.addedAt,
  installDir: (e: GameEdit) => e.install.installDir,
  installed: (e: GameEdit) => e.install.installed,
  launch: (e: GameEdit) => e.actions.integration,
} satisfies Record<string, (e: GameEdit) => FieldValue<unknown>>;
type OverridableKey = keyof typeof OVERRIDABLE;

export interface Draft {
  name: string | null;
  sortName: string | null;
  releaseDate: string | null;
  description: string | null;
  userScore: number | null;
  criticScore: number | null;
  communityScore: number | null;
  version: string | null;
  notes: string | null;
  manual: string | null;
  playtimeSecs: number | null;
  sessionCount: number | null;
  lastPlayed: number | null;
  addedAt: number | null;
  installDir: string | null;
  installed: boolean | null;
  launch: LaunchSpec | null;
  /** Erro do formulário da ação da integração (código de `edit.launchError.*`); fica fora do patch. */
  launchError: string | null;
  installSize: number | null;
  prefText: string | null;
  prefArt: string | null;
  terms: Record<TermField, string[]>;
  tags: string[];
  collections: number[];
  hidden: boolean;
  favorite: boolean;
  hdr: boolean;
  includeIntegration: boolean;
  links: Link[];
  actions: Action[];
  companions: Companion[];
  scripts: Record<Stage, Script>;
}

/** Um campo do rascunho, ou um termo (`terms.genres`). */
export type DraftPath = keyof Draft | `terms.${TermField}`;

/** O valor que vale: o editado, se houver. */
export const eff = <T,>(f: FieldValue<T> | undefined): T | null => (f ? (f.edited ?? f.source) : null);

export function draftOf(e: GameEdit): Draft {
  const over = Object.fromEntries(
    Object.entries(OVERRIDABLE).map(([k, get]) => [k, eff(get(e) as FieldValue<unknown>)]),
  ) as Pick<Draft, OverridableKey>;
  return {
    ...over,
    launchError: null,
    installSize: e.install.installSize,
    prefText: e.advanced.prefText,
    prefArt: e.advanced.prefArt,
    terms: Object.fromEntries(
      TERM_FIELDS.map((f) => {
        const v = e.general.terms[f];
        return [f, (v && eff(v)) ?? []];
      }),
    ) as Record<TermField, string[]>,
    tags: e.general.tags,
    collections: e.general.collections,
    hidden: e.advanced.hidden,
    favorite: e.advanced.favorite,
    hdr: e.advanced.hdr,
    includeIntegration: e.actions.includeIntegration,
    links: e.links,
    actions: e.actions.list,
    companions: e.actions.companions,
    scripts: { pre: e.scripts.pre, post_start: e.scripts.postStart, post_exit: e.scripts.postExit },
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Texto vazio é "sem edição". */
const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

/** O que o Salvar manda: só o que mudou; `null` onde a usuária voltou ao original. */
export function buildPatch(edit: GameEdit, draft: Draft, reverted: ReadonlySet<DraftPath>): GameEditPatch {
  const start = draftOf(edit);
  const patch: Record<string, unknown> = {};
  for (const [k, get] of Object.entries(OVERRIDABLE) as [OverridableKey, (e: GameEdit) => FieldValue<unknown>][]) {
    if (reverted.has(k)) {
      if (get(edit).edited !== null) patch[k] = null;
      continue;
    }
    if (same(draft[k], start[k])) continue;
    let v = blankToNull(draft[k]);
    if (k === "description" && typeof v === "string") v = sanitizeHtml(v);
    patch[k] = v;
  }
  for (const k of ["installSize", "prefText", "prefArt"] as const) {
    if (!same(draft[k], start[k])) patch[k] = blankToNull(draft[k]);
  }
  for (const k of ["tags", "collections", "hidden", "favorite", "hdr", "includeIntegration", "links", "actions", "companions"] as const) {
    if (!same(draft[k], start[k])) patch[k] = draft[k];
  }
  const terms: Partial<Record<TermField, string[] | null>> = {};
  for (const f of TERM_FIELDS) {
    if (reverted.has(`terms.${f}`)) {
      if (edit.general.terms[f]?.edited != null) terms[f] = null;
    } else if (!same(draft.terms[f], start.terms[f])) terms[f] = draft.terms[f];
  }
  if (Object.keys(terms).length) patch.terms = terms;
  const scripts: Partial<Record<Stage, Script>> = {};
  for (const s of Object.keys(draft.scripts) as Stage[]) {
    if (!same(draft.scripts[s], start.scripts[s])) scripts[s] = draft.scripts[s];
  }
  if (Object.keys(scripts).length) patch.scripts = scripts;
  return patch as GameEditPatch;
}

const isScore = (v: number | null) => v === null || (Number.isInteger(v) && v >= 0 && v <= 100);
const isUrl = (v: string) => /^https?:\/\/\S+$/i.test(v.trim());

/** Erros por aba, como chaves de texto (`gameEdit.error.*`). */
export function validate(d: Draft): Record<TabId, string[]> {
  const errors: Record<TabId, string[]> = {
    general: [], advanced: [], media: [], links: [], install: [], stores: [], actions: [], scripts: [], achievements: [],
  };
  for (const k of ["userScore", "criticScore", "communityScore"] as const) {
    if (!isScore(d[k])) errors.general.push(k);
  }
  if (d.releaseDate && !/^\d{4}-\d{2}-\d{2}$/.test(d.releaseDate)) errors.general.push("releaseDate");
  for (const f of SINGLE_TERMS) {
    if (d.terms[f].length > 1) errors.general.push(`terms.${f}`);
  }
  for (const k of ["playtimeSecs", "sessionCount"] as const) {
    const v = d[k];
    if (v !== null && (!Number.isInteger(v) || v < 0)) errors.advanced.push(k);
  }
  if (d.manual && !isUrl(d.manual) && !/^[a-z]:[\\/]/i.test(d.manual.trim())) errors.advanced.push("manual");
  d.links.forEach((l, i) => {
    if (!l.name.trim() || !isUrl(l.url)) errors.links.push(`link${i}`);
  });
  d.actions.forEach((a, i) => {
    // A ação Emulador sem caminho abre a ROM do próprio jogo.
    if (!a.name.trim() || (!a.path.trim() && a.kind !== "emulator")) errors.actions.push(`action${i}`);
  });
  if (d.launchError) errors.actions.push("launch");
  d.companions.forEach((c, i) => {
    if (!c.path.trim()) errors.actions.push(`companion${i}`);
  });
  return errors;
}

function read(d: Draft, path: DraftPath): unknown {
  return path.startsWith("terms.") ? d.terms[path.slice(6) as TermField] : d[path as keyof Draft];
}

function write(d: Draft, path: DraftPath, value: unknown): Draft {
  if (path.startsWith("terms.")) return { ...d, terms: { ...d.terms, [path.slice(6)]: value } };
  return { ...d, [path]: value };
}

/** Rascunho da tela "Editar jogo": nada vai para o núcleo antes do Salvar (ou do Aplicar). */
export function useEditDraft(initial: GameEdit) {
  // O que o rascunho compara: a leitura que a tela recebe (acompanha a mídia aplicada na hora) ou, depois do Aplicar, a relida.
  const [rebased, setRebased] = useState<GameEdit | null>(null);
  const edit = rebased ?? initial;
  const [draft, setDraft] = useState(() => draftOf(initial));
  const [reverted, setReverted] = useState<ReadonlySet<DraftPath>>(new Set());
  // Campo com erro que o Salvar pede para mostrar: o campo rola até ele e leva o foco.
  const [reveal, setReveal] = useState<string | null>(null);

  const source = (path: DraftPath): unknown => {
    if (path.startsWith("terms.")) return edit.general.terms[path.slice(6) as TermField]?.source ?? [];
    const get = OVERRIDABLE[path as OverridableKey];
    return get ? get(edit).source : undefined;
  };
  const hasEdit = (path: DraftPath): boolean => {
    if (path.startsWith("terms.")) return edit.general.terms[path.slice(6) as TermField]?.edited != null;
    const get = OVERRIDABLE[path as OverridableKey];
    return !!get && get(edit).edited !== null;
  };

  const patch = useMemo(() => buildPatch(edit, draft, reverted), [edit, draft, reverted]);
  const errors = useMemo(() => validate(draft), [draft]);

  return {
    edit,
    draft,
    get: (path: DraftPath) => read(draft, path),
    set(path: DraftPath, value: unknown) {
      setDraft((d) => write(d, path, value));
      setReverted((r) => {
        if (!r.has(path)) return r;
        const next = new Set(r);
        next.delete(path);
        return next;
      });
    },
    /** "Voltar ao original": mostra o valor da fonte e manda `null` ao salvar. */
    reset(path: DraftPath) {
      setDraft((d) => write(d, path, source(path) ?? null));
      setReverted((r) => new Set(r).add(path));
    },
    /** Tem edição gravada que ainda não foi desfeita (mostra "Voltar ao original"). */
    canReset: (path: DraftPath) => hasEdit(path) && !reverted.has(path),
    source,
    dirty: Object.keys(patch).length > 0,
    errors,
    reveal,
    setReveal,
    toPatch: () => patch,
    /** Depois do Aplicar: `next` (relido do núcleo) vira a base, e nada mais conta como alteração. */
    rebase(next: GameEdit) {
      setRebased(next);
      setDraft(draftOf(next));
      setReverted(new Set());
    },
    /** Aplica vários campos de uma vez (Baixar metadados). */
    merge(values: Partial<Record<DraftPath, unknown>>) {
      setDraft((d) =>
        Object.entries(values).reduce((acc, [p, v]) => write(acc, p as DraftPath, v), d),
      );
    },
  };
}

export type EditDraft = ReturnType<typeof useEditDraft>;
