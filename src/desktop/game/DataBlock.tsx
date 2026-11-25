import type { ReactNode } from "react";
import { openExternal, openGameFolder, openPcgwPath } from "../../data/api";
import { useT } from "../../data/i18n";
import { usePcgw } from "../../data/queries";
import { storeNames } from "../grid/storeChoice";
import type { GameDetail, GameEdit, MetadataState, PcgwPath, TermField } from "../../data/types";
import { formatBytes } from "../edit/game/tabs/Install";
import { eff } from "../edit/game/useEditDraft";
import { useErrorToast } from "../../ui/Toast";
import SectionTitle from "./SectionTitle";

const META_KEY: Record<MetadataState, string> = {
  done: "data.metaDone",
  needs_confirm: "data.metaNeedsConfirm",
  pending: "data.metaPending",
  none: "data.metaNone",
};

const CRITIC: Record<string, string> = { metacritic: "Metacritic", igdb: "IGDB" };

/** Do PCGamingWiki: o valor vem escrito; desconhecido não aparece. */
const PCGW_TRI = ["windowed", "borderless", "ultrawide", "hdr", "fps", "controller"] as const;

export const termList = (edit: GameEdit | undefined, f: TermField) => eff(edit?.general.terms[f]) ?? [];

/** Caminho que abre no Explorer ao clicar; quem decide a pasta é o núcleo, que só abre a que existe. */
function OpenLink({ path, onOpen, children }: { path: string; onOpen: () => Promise<void>; children: ReactNode }) {
  const t = useT();
  const fail = useErrorToast();
  return (
    <button type="button" className="data-folder data-open" title={t("data.openFolder", { path })} onClick={() => void onOpen().catch(fail)}>
      {children}
    </button>
  );
}

/** Caminhos do wiki; `<path-to-game>` vira a pasta do jogo quando o Prisma a conhece. */
function Paths({ gameId, kind, list, dir }: { gameId: number; kind: "config" | "saves"; list: PcgwPath[]; dir: string | null }) {
  return (
    <span className="data-paths">
      {list.map((p, i) => {
        const path = dir ? p.path.replace("<path-to-game>", dir) : p.path;
        return (
          <OpenLink key={`${i}-${p.path}`} path={path} onOpen={() => openPcgwPath(gameId, kind, i)}>
            {p.system !== "Windows" && <small className="mono">{p.system}</small>}
            {path}
          </OpenLink>
        );
      })}
    </span>
  );
}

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
  const pcgw = usePcgw(game.id).data?.data;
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
  add("src", t("data.source"), <span className="mono">{storeNames(game, t)}</span>);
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
        {edit.links.map((l, i) => (
          <button key={`${i}-${l.url}`} type="button" className="data-tag data-link mono" title={l.url} onClick={() => void openExternal(l.url)}>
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
      <OpenLink path={game.installDir} onOpen={() => openGameFolder(game.id, "install")}>
        {game.installDir}
      </OpenLink>,
    );
  }
  if (pcgw) {
    if (pcgw.api.length > 0) {
      add("pcgw-api", t("pcgw.chip.api"), <span className="mono">{pcgw.api.map((a) => t(`pcgw.api.${a}`)).join(", ")}</span>);
    }
    for (const k of PCGW_TRI) {
      if (pcgw[k] !== "unknown") add(`pcgw-${k}`, t(`pcgw.chip.${k}`), <span className="mono">{t(`pcgw.tri.${pcgw[k]}`)}</span>);
    }
    if (pcgw.config.length > 0) add("pcgw-config", t("pcgw.config"), <Paths gameId={game.id} kind="config" list={pcgw.config} dir={game.installDir || null} />);
    if (pcgw.saves.length > 0) add("pcgw-saves", t("pcgw.saves"), <Paths gameId={game.id} kind="saves" list={pcgw.saves} dir={game.installDir || null} />);
  }
  return (
    <section>
      <SectionTitle n="04">{t("section.data")}</SectionTitle>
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
