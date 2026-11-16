import type { ReactNode } from "react";
import { openExternal } from "../../data/api";
import { useT } from "../../data/i18n";
import type { FieldValue, GameDetail, GameEdit, MetadataState, TermField } from "../../data/types";
import { formatBytes } from "../edit/game/tabs/Install";
import SectionTitle from "./SectionTitle";

const META_KEY: Record<MetadataState, string> = {
  done: "data.metaDone",
  needs_confirm: "data.metaNeedsConfirm",
  pending: "data.metaPending",
  none: "data.metaNone",
};

const CRITIC: Record<string, string> = { metacritic: "Metacritic", igdb: "IGDB" };

/** O valor que vale: o editado, se houver. */
export const eff = <T,>(f: FieldValue<T> | undefined): T | null => (f ? (f.edited ?? f.source) : null);
export const termList = (edit: GameEdit | undefined, f: TermField) => eff(edit?.general.terms[f]) ?? [];

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="data-row">
      <dt className="mono">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * `03 DADOS`. O núcleo não informa o provedor por campo, só o estado de confirmação;
 * por isso "metadados" mostra só esse estado.
 */
export default function DataBlock({ game, edit }: { game: GameDetail; edit?: GameEdit }) {
  const t = useT();
  const tone =
    game.metadataState === "done"
      ? "secondary"
      : game.metadataState === "needs_confirm"
        ? "tertiary"
        : "dim";
  const rows: { key: string; label: string; value: ReactNode }[] = [];
  const add = (key: string, label: string, value: ReactNode) => rows.push({ key, label, value });
  const g = edit?.general;
  const terms = (f: TermField) => termList(edit, f).join(", ");
  const dev = edit ? terms("developers") : game.text.developer;
  if (dev) add("dev", t("data.studio"), dev);
  const release = eff(g?.releaseDate) ?? game.text.release_date;
  if (release) add("rel", t("data.release"), release);
  const termRows = [
    ["platform", "data.platform"],
    ["series", "data.series"],
    ["region", "data.region"],
    ["completion", "data.completion"],
  ] as const;
  for (const [f, key] of termRows) {
    const v = terms(f);
    if (v) add(f, t(key), v);
  }
  const version = eff(edit?.advanced.version);
  if (version) add("ver", t("data.version"), version);
  const critic = g?.criticSource ? (CRITIC[g.criticSource] ?? g.criticSource) : null;
  const scores = [
    ["user", "data.userScore", eff(g?.userScore)],
    ["critic", "data.criticScore", eff(g?.criticScore)],
    ["community", "data.communityScore", eff(g?.communityScore)],
  ] as const;
  for (const [key, label, v] of scores) {
    if (v === null) continue;
    const shown = key === "critic" && critic ? t("data.scoreFrom", { score: String(v), source: critic }) : String(v);
    add(key, t(label), <span className="mono">{shown}</span>);
  }
  const size = edit?.install.installSize;
  if (size != null) add("size", t("data.size"), <span className="mono">{formatBytes(size)}</span>);
  add("src", t("data.source"), <span className="mono">{t(`source.${game.source}`)}</span>);
  add(
    "meta",
    t("data.metadata"),
    <span className="mono data-meta" data-tone={tone}>
      {t(META_KEY[game.metadataState])}
    </span>,
  );
  if (game.tags.length > 0) {
    add(
      "tags",
      t("data.tags"),
      <span className="data-tags">
        {game.tags.map((tag) => (
          <span key={tag} className="data-tag mono">
            {tag}
          </span>
        ))}
      </span>,
    );
  }
  if (edit && edit.links.length > 0) {
    add(
      "links",
      t("data.links"),
      <span className="data-tags">
        {edit.links.map((l) => (
          <button key={l.url} type="button" className="data-tag data-link mono" title={l.url} onClick={() => void openExternal(l.url)}>
            {l.name}
          </button>
        ))}
      </span>,
    );
  }
  if (game.installDir) {
    add(
      "dir",
      t("data.folder"),
      <span className="data-folder" title={game.installDir}>
        {game.installDir}
      </span>,
    );
  }
  return (
    <section>
      <SectionTitle n="03">{t("section.data")}</SectionTitle>
      <dl className="data-list">
        {rows.map((r) => (
          <Row key={r.key} label={r.label}>
            {r.value}
          </Row>
        ))}
      </dl>
    </section>
  );
}
