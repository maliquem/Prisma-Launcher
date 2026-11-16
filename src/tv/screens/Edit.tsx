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
  useSetHidden,
  useSetOverride,
  useTagGame,
  useTags,
  useUntagGame,
} from "../../data/queries";
import type { FieldValue, GameEditPatch, TermField } from "../../data/types";
import { ART_PROVIDERS, TEXT_PROVIDERS } from "../../desktop/edit/launchSpec";
import { useToast } from "../../ui/Toast";
import { useLayer } from "../overlays/layer";
import { HintBar } from "../ui/HintBar";
import { Keyboard } from "../ui/Keyboard";
import { OptionRow } from "../ui/OptionRow";
import { ActionRow, DesktopOnly, Section, useRowsScreen } from "./Settings";

/** Campo de texto curto: teclado na tela numa camada; OK grava, B desiste. */
function TextEntry({ label, initial, onDone, onClose }: { label: string; initial: string; onDone(v: string): void; onClose(): void }) {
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
    </div>
  );
}

type Entry = { label: string; initial: string; onDone(v: string): void };

/** Edição do jogo na tela cheia: o que o diálogo do desktop muda sem caminho de arquivo. */
export function Edit({ id, onBack }: { id: number; onBack(): void }) {
  const t = useT();
  const toast = useToast();
  const g = useGame(id).data;
  const allTags = useTags().data ?? [];
  const cols = useCollections().data ?? [];
  const setOverride = useSetOverride();
  const fav = useSetFavorite();
  const hidden = useSetHidden();
  const tag = useTagGame();
  const untag = useUntagGame();
  const add = useAddToCollection();
  const remove = useRemoveFromCollection();
  const ge = useGameEdit(id).data;
  const saveEdit = useSaveGameEdit();
  const root = useRef<HTMLDivElement>(null);
  const [entry, setEntry] = useState<Entry | null>(null);
  useRowsScreen(root, onBack, !!g);

  if (!g) return <div ref={root} className="tv-screen tv-lines" />;

  const onError = (e: unknown) => toast.show(errorText(e), { tone: "error" });
  const over = (key: string, value: string | null) => setOverride.mutate({ id, key, value }, { onError });
  const save = (patch: GameEditPatch) => saveEdit.mutate({ id, patch }, { onError });
  const cut = (s: string) => (s.length > 70 ? `${s.slice(0, 70)}…` : s);
  // Campo de texto dos metadados: mostra o editado ou o da fonte; vazio volta ao original.
  const textRow = (label: string, value: string | null, patch: (v: string | null) => GameEditPatch) => (
    <ActionRow
      key={label}
      label={label}
      hint={value ? cut(value) : "—"}
      onPress={() =>
        setEntry({
          label,
          initial: value ?? "",
          onDone: (v) => {
            const x = v.trim();
            if (x !== (value ?? "")) save(patch(x || null));
          },
        })
      }
    />
  );
  const val = <T,>(f: FieldValue<T> | undefined) => f?.edited ?? f?.source ?? null;
  const termRow = (field: TermField, label: string) =>
    textRow(label, val(ge?.general.terms[field])?.join(", ") || null, (v) => ({
      terms: { [field]: v ? v.split(",").map((x) => x.trim()).filter(Boolean) : null },
    }));
  const tags = [...new Set([...g.tags, ...allTags])];
  const prefOptions = (list: readonly string[]) => [
    { value: "", label: t("edit.prefAuto") },
    ...list.map((p) => ({ value: p, label: t(`provider.${p}`) })),
  ];

  return (
    <div ref={root} className="tv-screen tv-lines">
      <div className="tv-rhead">
        <div className="tv-sub">{t("edit.title")}</div>
        <h1>{g.name}</h1>
      </div>
      <div className="tv-rbody" data-sy data-pad="140">
        <Section n={1} title={t("tv.edit.basics")}>
          <ActionRow
            label={t("edit.name")}
            hint={g.name}
            onPress={() =>
              setEntry({
                label: t("edit.name"),
                initial: g.name,
                onDone: (v) => {
                  const name = v.trim();
                  if (name !== g.name) over("name", name === "" ? null : name);
                },
              })
            }
          />
          <ActionRow
            label={t("edit.platform")}
            hint={g.overrides.platform ?? "—"}
            onPress={() =>
              setEntry({
                label: t("edit.platform"),
                initial: g.overrides.platform ?? "",
                onDone: (v) => over("platform", v.trim() || null),
              })
            }
          />
          <OptionRow kind="toggle" label={t("edit.favorite")} value={g.favorite} onChange={(on) => fav.mutate({ id, on }, { onError })} />
          <OptionRow kind="toggle" label={t("edit.hidden")} value={g.hidden} onChange={(on) => hidden.mutate({ id, on }, { onError })} />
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

        {ge && (
          <Section n={2} title={t("tv.edit.meta")}>
            <p className="tv-note">{t("tv.meta.hint")}</p>
            {textRow(t("tv.meta.description"), val(ge.general.description), (v) => ({ description: v }))}
            {textRow(t("tv.meta.releaseDate"), val(ge.general.releaseDate), (v) => ({ releaseDate: v }))}
            {termRow("developers", t("tv.meta.developers"))}
            {termRow("publishers", t("tv.meta.publishers"))}
            {termRow("genres", t("tv.meta.genres"))}
            {termRow("series", t("tv.meta.series"))}
            {textRow(t("tv.meta.sortName"), val(ge.general.sortName), (v) => ({ sortName: v }))}
            {textRow(t("tv.meta.version"), val(ge.advanced.version), (v) => ({ version: v }))}
            {textRow(t("tv.meta.notes"), val(ge.advanced.notes), (v) => ({ notes: v }))}
          </Section>
        )}

        <Section n={ge ? 3 : 2} title={t("edit.tags")}>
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
            label={t("edit.tagAdd")}
            onPress={() =>
              setEntry({
                label: t("edit.tagAdd"),
                initial: "",
                onDone: (v) => {
                  if (v.trim()) tag.mutate({ id, name: v.trim() }, { onError });
                },
              })
            }
          />
        </Section>

        {cols.length > 0 && (
          <Section n={ge ? 4 : 3} title={t("edit.collections")}>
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

        <Section n={(ge ? 4 : 3) + (cols.length > 0 ? 1 : 0)} title={t("tv.edit.artExe")}>
          <DesktopOnly />
        </Section>
      </div>
      {entry && <TextEntry {...entry} onClose={() => setEntry(null)} />}
      <HintBar
        items={[
          ["confirm", t("tv.select")],
          ["back", t("tv.back")],
        ]}
      />
    </div>
  );
}
