import { useRef, useState } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import {
  useAddToCollection,
  useCollections,
  useGame,
  useGameEdit,
  useRemoveFromCollection,
  useSaveGameEdit,
  useSetFavorite,
  useSetDefaultStore,
  useSetHidden,
  useSetOverride,
  useSetStoreOff,
  useTagGame,
  useTags,
  useUntagGame,
} from "../../data/queries";
import type { FieldValue, GameEditPatch, TermField } from "../../data/types";
import { TERM_FIELDS } from "../../desktop/edit/game/useEditDraft";
import { ART_PROVIDERS, TEXT_PROVIDERS } from "../../desktop/edit/launchSpec";
import { storesOf } from "../../desktop/grid/storeChoice";
import { useToast } from "../../ui/Toast";
import { useLayer } from "../overlays/layer";
import { HintBar } from "../ui/HintBar";
import { Keyboard, KeyboardHints } from "../ui/Keyboard";
import { OptionRow } from "../ui/OptionRow";
import { ActionRow, DesktopOnly, Section, useRowsScreen } from "./Settings";

/** Campo de texto curto: teclado na tela numa camada; OK grava, B desiste. */
export function TextEntry({ label, initial, onDone, onClose }: { label: string; initial: string; onDone(v: string): void; onClose(): void }) {
  const t = useT();
  const [v, setV] = useState(initial);
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, onClose);
  return (
    <div ref={ref} className="tv-ov tv-search">
      <div className="tv-bgx" />
      <div className="tv-swrap">
        <div className="tv-lbl">{label}</div>
        <div className="tv-field">
          {v}
          <i />
        </div>
        <Keyboard
          value={v}
          onChange={setV}
          onDone={(x) => {
            onClose();
            onDone(x);
          }}
        />
      </div>
      <KeyboardHints back={t("common.cancel")} />
    </div>
  );
}

type Entry = { label: string; initial: string; onDone(v: string): void };

const val = <T,>(f: FieldValue<T> | undefined) => f?.edited ?? f?.source ?? null;
const cut = (s: string) => (s.length > 70 ? `${s.slice(0, 70)}…` : s);
/** A descrição vem em HTML; na TV ela é lida e editada como texto. */
const plain = (html: string | null) =>
  html ? (new DOMParser().parseFromString(html, "text/html").body.textContent ?? "").trim() : "";
const pad = (n: number) => String(n).padStart(2, "0");
const hmm = (secs: number) => `${Math.floor(secs / 3600)}:${pad(Math.floor((secs % 3600) / 60))}`;
/** "12:30" ou "12" → segundos; outra coisa → NaN. */
function fromHmm(v: string): number {
  const m = /^(\d+)(?::([0-5]?\d))?$/.exec(v);
  return m ? Number(m[1]) * 3600 + Number(m[2] ?? 0) * 60 : NaN;
}
const ymd = (secs: number | null) => {
  if (secs === null) return "";
  const d = new Date(secs * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** "AAAA-MM-DD" em hora local → segundos; outra coisa → NaN. */
const fromYmd = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? Math.floor(new Date(`${v}T12:00`).getTime() / 1000) : NaN);

/** Edição do jogo na tela cheia: as abas do editor do desktop como seções, sem caminhos de arquivo. */
export function Edit({ id, onBack }: { id: number; onBack(): void }) {
  const t = useT();
  const toast = useToast();
  const g = useGame(id).data;
  const ge = useGameEdit(id).data;
  const allTags = useTags().data ?? [];
  const cols = useCollections().data ?? [];
  const setOverride = useSetOverride();
  const saveEdit = useSaveGameEdit();
  const fav = useSetFavorite();
  const hidden = useSetHidden();
  const tag = useTagGame();
  const untag = useUntagGame();
  const add = useAddToCollection();
  const remove = useRemoveFromCollection();
  const storeOff = useSetStoreOff();
  const storeDefault = useSetDefaultStore();
  const root = useRef<HTMLDivElement>(null);
  const [entry, setEntry] = useState<Entry | null>(null);
  useRowsScreen(root, onBack, !!g && !!ge);

  if (!g || !ge) return <div ref={root} className="tv-screen tv-lines" data-tv-edit />;

  const onError = (e: unknown) => toast.show(errorText(e), { tone: "error" });
  const over = (key: string, value: string | null) => setOverride.mutate({ id, key, value }, { onError });
  const save = (patch: GameEditPatch) => saveEdit.mutate({ id, patch }, { onError });
  const bad = (field: string) => toast.show(t("error.invalid_field", { field }), { tone: "error" });

  /**
   * Linha que abre o teclado. `parse` converte o texto (vazio → null, que volta ao original);
   * NaN avisa campo inválido e não grava.
   */
  const textRow = <V,>(
    label: string,
    shown: string,
    parse: (v: string) => V | null,
    patch: (v: V | null) => GameEditPatch,
    entryLabel = label,
  ) => (
    <ActionRow
      key={label}
      label={label}
      hint={shown ? cut(shown) : "—"}
      onPress={() =>
        setEntry({
          label: entryLabel,
          initial: shown,
          onDone: (raw) => {
            const x = raw.trim();
            if (x === shown) return;
            const v = x === "" ? null : parse(x);
            if (typeof v === "number" && Number.isNaN(v)) return bad(label);
            save(patch(v));
          },
        })
      }
    />
  );
  const str = (label: string, f: FieldValue<string>, patch: (v: string | null) => GameEditPatch, entryLabel?: string) =>
    textRow(label, val(f) ?? "", (v) => v, patch, entryLabel);
  const num = (label: string, shown: string, parse: (v: string) => number, patch: (v: number | null) => GameEditPatch, entryLabel?: string) =>
    textRow(label, shown, parse, patch, entryLabel);
  const score = (k: "userScore" | "criticScore" | "communityScore") =>
    num(t(`gameEdit.${k}`), String(val(ge.general[k]) ?? ""), (v) => (/^\d+$/.test(v) && +v <= 100 ? +v : NaN), (v) => ({ [k]: v }), `${t(`gameEdit.${k}`)} (0–100)`);
  const term = (field: TermField) =>
    textRow(
      t(`gameEdit.term.${field}`),
      val(ge.general.terms[field])?.join(", ") ?? "",
      (v) => v.split(",").map((x) => x.trim()).filter(Boolean),
      (v) => ({ terms: { [field]: v } }),
    );
  const when = (k: "lastPlayed" | "addedAt") =>
    num(t(`gameEdit.${k}`), ymd(val(ge.advanced[k])), fromYmd, (v) => ({ [k]: v }), `${t(`gameEdit.${k}`)} (${t("tv.edit.dateFmt")})`);

  const links = ge.links;
  const tags = [...new Set([...g.tags, ...allTags])];
  const prefOptions = (list: readonly string[]) => [
    { value: "", label: t("edit.prefAuto") },
    ...list.map((p) => ({ value: p, label: t(`provider.${p}`) })),
  ];
  const installed = ge.install.installed.edited;
  const stores = storesOf(g);
  const storesOn = stores.filter((s) => !s.off);
  let n = 0;

  return (
    <div ref={root} className="tv-screen tv-lines" data-tv-edit>
      <div className="tv-rhead">
        <div className="tv-sub">{t("edit.title")}</div>
        <h1>{g.name}</h1>
      </div>
      <div className="tv-rbody" data-sy data-pad="140">
        <Section n={++n} title={t("gameEdit.tab.general")}>
          <p className="tv-note">{t("tv.edit.emptyHint")}</p>
          {str(t("edit.name"), ge.general.name, (name) => ({ name }))}
          {str(t("gameEdit.sortName"), ge.general.sortName, (sortName) => ({ sortName }))}
          {str(t("gameEdit.releaseDate"), ge.general.releaseDate, (releaseDate) => ({ releaseDate }), `${t("gameEdit.releaseDate")} (${t("tv.edit.dateFmt")})`)}
          {textRow(t("gameEdit.description"), plain(val(ge.general.description)), (v) => v, (description) => ({ description }))}
          {score("userScore")}
          {score("criticScore")}
          {score("communityScore")}
        </Section>

        <Section n={++n} title={t("tv.edit.terms")}>
          <p className="tv-note">{t("tv.edit.listHint")}</p>
          {TERM_FIELDS.map(term)}
        </Section>

        <Section n={++n} title={t("edit.tags")}>
          {tags.map((name) => (
            <OptionRow
              key={name}
              kind="toggle"
              label={name}
              value={g.tags.includes(name)}
              onChange={(on) => (on ? tag : untag).mutate({ id, name }, { onError })}
            />
          ))}
          <ActionRow
            label={t("tv.edit.tagAdd")}
            onPress={() =>
              setEntry({
                label: t("tv.edit.tagAdd"),
                initial: "",
                onDone: (v) => {
                  if (v.trim()) tag.mutate({ id, name: v.trim() }, { onError });
                },
              })
            }
          />
        </Section>

        {cols.length > 0 && (
          <Section n={++n} title={t("edit.collections")}>
            {cols.map((c) => (
              <OptionRow
                key={c.id}
                kind="toggle"
                label={c.name}
                value={g.collections.includes(c.id)}
                onChange={(on) => (on ? add : remove).mutate({ id: c.id, gameId: id }, { onError })}
              />
            ))}
          </Section>
        )}

        <Section n={++n} title={t("gameEdit.tab.advanced")}>
          <OptionRow kind="toggle" label={t("edit.favorite")} value={g.favorite} onChange={(on) => fav.mutate({ id, on }, { onError })} />
          <OptionRow kind="toggle" label={t("edit.hidden")} value={g.hidden} onChange={(on) => hidden.mutate({ id, on }, { onError })} />
          <OptionRow kind="toggle" label={t("gameEdit.hdr")} value={ge.advanced.hdr} onChange={(hdr) => save({ hdr })} />
          {num(t("gameEdit.playtime"), hmm(val(ge.advanced.playtimeSecs) ?? 0), fromHmm, (playtimeSecs) => ({ playtimeSecs }), `${t("gameEdit.playtime")} (h:mm)`)}
          {num(t("gameEdit.sessionCount"), String(val(ge.advanced.sessionCount) ?? 0), (v) => (/^\d+$/.test(v) ? +v : NaN), (sessionCount) => ({ sessionCount }))}
          {when("lastPlayed")}
          {when("addedAt")}
          {str(t("gameEdit.version"), ge.advanced.version, (version) => ({ version }))}
          {str(t("gameEdit.manual"), ge.advanced.manual, (manual) => ({ manual }))}
          {str(t("gameEdit.notes"), ge.advanced.notes, (notes) => ({ notes }))}
          <OptionRow
            kind="cycle"
            label={t("edit.prefText")}
            value={g.overrides["pref.text"] ?? ""}
            options={prefOptions(TEXT_PROVIDERS)}
            onChange={(v) => over("pref.text", v || null)}
          />
          <OptionRow
            kind="cycle"
            label={t("edit.prefArt")}
            value={g.overrides["pref.art"] ?? ""}
            options={prefOptions(ART_PROVIDERS)}
            onChange={(v) => over("pref.art", v || null)}
          />
          {g.source === "steam" && (
            <OptionRow
              kind="toggle"
              label={t("edit.steamSync")}
              hint={t("edit.steamSyncHint")}
              value={g.overrides["steam.sync"] === undefined}
              onChange={(on) => over("steam.sync", on ? null : "off")}
            />
          )}
        </Section>

        <Section n={++n} title={t("gameEdit.tab.links")}>
          {links.length > 0 && <p className="tv-note">{t("tv.edit.linkHint")}</p>}
          {links.map((l, i) => (
            <ActionRow
              key={i}
              label={l.name}
              hint={l.url}
              onPress={() =>
                setEntry({
                  label: l.name,
                  initial: l.url,
                  onDone: (v) => {
                    const url = v.trim();
                    if (url === l.url) return;
                    save({ links: url ? links.map((x, j) => (j === i ? { ...x, url } : x)) : links.filter((_, j) => j !== i) });
                  },
                })
              }
            />
          ))}
          <ActionRow
            label={t("tv.edit.linkAdd")}
            onPress={() =>
              setEntry({
                label: t("gameEdit.links.name", { n: links.length + 1 }),
                initial: "",
                onDone: (name) => {
                  if (!name.trim()) return;
                  setEntry({
                    label: t("gameEdit.links.url", { n: links.length + 1 }),
                    initial: "",
                    onDone: (url) => {
                      if (url.trim()) save({ links: [...links, { name: name.trim(), url: url.trim() }] });
                    },
                  });
                },
              })
            }
          />
        </Section>

        <Section n={++n} title={t("gameEdit.tab.install")}>
          {str(t("gameEdit.installDir"), ge.install.installDir, (installDir) => ({ installDir }))}
          <OptionRow
            kind="cycle"
            label={t("gameEdit.installed")}
            hint={t("gameEdit.installedHint")}
            value={installed === null ? "" : installed ? "1" : "0"}
            options={[
              { value: "", label: t("tv.edit.installedAuto") },
              { value: "1", label: t("tv.edit.yes") },
              { value: "0", label: t("tv.edit.no") },
            ]}
            onChange={(v) => save({ installed: v === "" ? null : v === "1" })}
          />
        </Section>

        {stores.length > 1 && (
          <Section n={++n} title={t("gameEdit.tab.stores")}>
            <p className="tv-note">{t("gameEdit.stores.instant")}</p>
            {stores.map((s) => (
              <OptionRow
                key={s.id}
                kind="toggle"
                label={t(`source.${s.source}`)}
                hint={t(s.installed ? "gameEdit.stores.installed" : "gameEdit.stores.notInstalled")}
                value={!s.off}
                // A última loja ligada não desliga: o Jogar ficaria sem onde abrir.
                disabled={!s.off && storesOn.length === 1}
                onChange={(on) => storeOff.mutate({ id: s.id, off: !on }, { onError })}
              />
            ))}
            <OptionRow
              kind="cycle"
              label={t("gameEdit.stores.default")}
              hint={t("gameEdit.stores.defaultHint")}
              value={String(storesOn.some((s) => s.id === g.storeDefault) ? g.storeDefault : "")}
              options={[
                { value: "", label: t("gameEdit.stores.ask") },
                ...storesOn.map((s) => ({ value: String(s.id), label: t(`source.${s.source}`) })),
              ]}
              onChange={(v) => storeDefault.mutate({ entry: id, store: v ? Number(v) : null }, { onError })}
            />
          </Section>
        )}

        <Section n={++n} title={t("tv.edit.desktopTabs")}>
          <DesktopOnly />
        </Section>
      </div>
      {entry && <TextEntry key={entry.label} {...entry} onClose={() => setEntry(null)} />}
      <HintBar
        items={[
          ["confirm", t("tv.select")],
          ["back", t("tv.back")],
        ]}
      />
    </div>
  );
}
