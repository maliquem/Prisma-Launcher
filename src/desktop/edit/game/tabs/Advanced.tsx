import { useT } from "../../../../data/i18n";
import { ART_PROVIDERS, TEXT_PROVIDERS } from "../../launchSpec";
import Field from "../Field";
import type { EditDraft } from "../useEditDraft";

const pad = (n: number) => String(n).padStart(2, "0");

/** Epoch em segundos ↔ valor de `<input type="datetime-local">` (hora local). */
function toLocalInput(secs: number | null): string {
  if (secs === null) return "";
  const d = new Date(secs * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromLocalInput(v: string): number | null {
  const ms = new Date(v).getTime();
  return v && !Number.isNaN(ms) ? Math.floor(ms / 1000) : null;
}

const int = (v: string) => (v.trim() === "" ? 0 : Math.max(0, Math.floor(Number(v)) || 0));

function Playtime({ draft }: { draft: EditDraft }) {
  const t = useT();
  const total = draft.draft.playtimeSecs ?? 0;
  const parts = { h: Math.floor(total / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
  const set = (k: keyof typeof parts, v: string) => {
    const p = { ...parts, [k]: int(v) };
    draft.set("playtimeSecs", p.h * 3600 + p.m * 60 + p.s);
  };
  const label = t("gameEdit.playtime");
  return (
    <Field
      label={label}
      htmlFor="ge-playtime-h"
      draft={draft}
      path="playtimeSecs"
      error={draft.errors.advanced.includes("playtimeSecs")}
      hint={total === 0 ? t("gameEdit.notPlayed") : null}
    >
      <div className="edit-inline ge-duration">
        {(["h", "m", "s"] as const).map((k) => (
          <label key={k} className="ge-unit mono">
            <input
              id={k === "h" ? "ge-playtime-h" : undefined}
              type="number"
              min={0}
              aria-label={t(`gameEdit.unit.${k}`)}
              value={parts[k]}
              onChange={(e) => set(k, e.target.value)}
            />
            {t(`gameEdit.unitShort.${k}`)}
          </label>
        ))}
      </div>
    </Field>
  );
}

function When({ draft, path }: { draft: EditDraft; path: "lastPlayed" | "addedAt" }) {
  const t = useT();
  const id = `ge-${path}`;
  return (
    <Field label={t(`gameEdit.${path}`)} htmlFor={id} draft={draft} path={path}>
      <input
        id={id}
        type="datetime-local"
        value={toLocalInput(draft.draft[path])}
        onChange={(e) => draft.set(path, fromLocalInput(e.target.value))}
      />
    </Field>
  );
}

function Text({ draft, path, placeholder }: { draft: EditDraft; path: "version" | "manual"; placeholder?: string }) {
  const t = useT();
  const id = `ge-${path}`;
  const bad = draft.errors.advanced.includes(path);
  return (
    <Field label={t(`gameEdit.${path}`)} htmlFor={id} draft={draft} path={path} error={bad}>
      <input
        id={id}
        aria-invalid={bad || undefined}
        placeholder={placeholder}
        value={draft.draft[path] ?? ""}
        onChange={(e) => draft.set(path, e.target.value)}
      />
    </Field>
  );
}

function Check({ checked, label, onChange }: { checked: boolean; label: string; onChange(v: boolean): void }) {
  return (
    <label className="edit-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

function Pref({ draft, path, options }: { draft: EditDraft; path: "prefText" | "prefArt"; options: readonly string[] }) {
  const t = useT();
  const id = `ge-${path}`;
  return (
    <Field label={t(`edit.${path}`)} htmlFor={id}>
      <select id={id} value={draft.draft[path] ?? ""} onChange={(e) => draft.set(path, e.target.value)}>
        <option value="">{t("edit.prefAuto")}</option>
        {options.map((p) => (
          <option key={p} value={p}>
            {t(`provider.${p}`)}
          </option>
        ))}
      </select>
    </Field>
  );
}

export default function Advanced({
  draft,
  steamSync,
  onSteamSync,
}: {
  draft: EditDraft;
  /** Só jogos da Steam; fica fora do rascunho (é um override à parte). */
  steamSync: boolean | null;
  onSteamSync(on: boolean): void;
}) {
  const t = useT();
  const d = draft.draft;
  const a = draft.edit.advanced;
  const sessionsBad = draft.errors.advanced.includes("sessionCount");
  const ro = (label: string, value: string) => (
    <div className="ge-field">
      <span className="ge-label mono">{label}</span>
      <span className="ge-readonly mono">{value}</span>
    </div>
  );

  return (
    <div className="ge-grid">
      <Playtime draft={draft} />
      <Field label={t("gameEdit.sessionCount")} htmlFor="ge-sessionCount" draft={draft} path="sessionCount" error={sessionsBad}>
        <input
          id="ge-sessionCount"
          type="number"
          min={0}
          aria-invalid={sessionsBad || undefined}
          value={d.sessionCount ?? 0}
          onChange={(e) => draft.set("sessionCount", int(e.target.value))}
        />
      </Field>
      <When draft={draft} path="lastPlayed" />
      <When draft={draft} path="addedAt" />
      <Text draft={draft} path="version" />
      <Text draft={draft} path="manual" placeholder="https://… / C:\…\manual.pdf" />
      <Field label={t("gameEdit.notes")} htmlFor="ge-notes" draft={draft} path="notes" wide>
        <textarea id="ge-notes" rows={4} value={d.notes ?? ""} onChange={(e) => draft.set("notes", e.target.value)} />
      </Field>
      <div className="edit-inline edit-flags ge-wide">
        <Check checked={d.favorite} label={t("edit.favorite")} onChange={(v) => draft.set("favorite", v)} />
        <Check checked={d.hidden} label={t("edit.hidden")} onChange={(v) => draft.set("hidden", v)} />
        <Check checked={d.hdr} label={t("gameEdit.hdr")} onChange={(v) => draft.set("hdr", v)} />
      </div>
      {steamSync !== null && (
        <div className="ge-field ge-wide">
          <Check checked={steamSync} label={t("edit.steamSync")} onChange={onSteamSync} />
          <p className="dialog-note">{t("edit.steamSyncHint")}</p>
        </div>
      )}
      <Pref draft={draft} path="prefText" options={TEXT_PROVIDERS} />
      <Pref draft={draft} path="prefArt" options={ART_PROVIDERS} />
      {ro(t("gameEdit.modifiedAt"), a.modifiedAt ? new Date(a.modifiedAt * 1000).toLocaleString() : "—")}
      {ro(t("gameEdit.library"), t(`source.${a.source}`))}
      {ro(t("gameEdit.id"), String(a.id))}
      {ro(t("gameEdit.sourceId"), a.sourceId || "—")}
    </div>
  );
}
