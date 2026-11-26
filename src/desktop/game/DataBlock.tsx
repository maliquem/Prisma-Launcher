import type { CSSProperties, ReactNode } from "react";
import { openExternal, openGameFolder, openPcgwPath } from "../../data/api";
import { useT } from "../../data/i18n";
import { usePcgw } from "../../data/queries";
import { storeNames } from "../grid/storeChoice";
import { SiteIcon } from "../../ui/siteIcons";
import { gameLinks, linkName, siteOf } from "../../ui/siteOf";
import type { GameDetail, GameEdit, Link, MetadataState, PcgwPath, TermField } from "../../data/types";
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

/** Caminho que abre no Explorer ao clicar; quem decide a pasta é o núcleo, que só abre a que existe. `readOnly` (TV) só mostra. */
function OpenLink({ path, onOpen, readOnly, children }: { path: string; onOpen: () => Promise<void>; readOnly?: boolean; children: ReactNode }) {
  const t = useT();
  const fail = useErrorToast();
  if (readOnly) return <span className="data-folder">{children}</span>;
  return (
    <button type="button" className="data-folder data-open" title={t("data.openFolder", { path })} onClick={() => void onOpen().catch(fail)}>
      {children}
    </button>
  );
}

/** Caminhos do wiki; `<path-to-game>` vira a pasta do jogo quando o Prisma a conhece. */
function Paths({ gameId, kind, list, dir, readOnly }: { gameId: number; kind: "config" | "saves"; list: PcgwPath[]; dir: string | null; readOnly?: boolean }) {
  return (
    <span className="data-paths">
      {list.map((p, i) => {
        const path = dir ? p.path.replace("<path-to-game>", dir) : p.path;
        return (
          <OpenLink key={`${i}-${p.path}`} path={path} readOnly={readOnly} onOpen={() => openPcgwPath(gameId, kind, i)}>
            {p.system !== "Windows" && <small className="mono">{p.system}</small>}
            {path}
          </OpenLink>
        );
      })}
    </span>
  );
}

function Row({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={className ? `data-row ${className}` : "data-row"}>
      <dt className="mono">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export interface DataRow {
  key: string;
  label: string;
  value: ReactNode;
  /** Caminhos longos: na TV ocupam a linha toda. */
  wide?: boolean;
}

/** Linhas de DADOS (sem os links). O núcleo não informa o provedor por campo, só o estado de confirmação: "metadados" mostra só esse estado. */
export function useDataRows(game: GameDetail, edit?: GameEdit, readOnly = false): DataRow[] {
  const t = useT();
  const pcgw = usePcgw(game.id).data?.data;
  const tone =
    game.metadataState === "done"
      ? "secondary"
      : game.metadataState === "needs_confirm"
        ? "tertiary"
        : "dim";
  const rows: DataRow[] = [];
  const add = (key: string, label: string, value: ReactNode, wide?: boolean) => rows.push({ key, label, value, wide });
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
  if (game.installDir) {
    add(
      "dir",
      t("data.folder"),
      <OpenLink path={game.installDir} readOnly={readOnly} onOpen={() => openGameFolder(game.id, "install")}>
        {game.installDir}
      </OpenLink>,
      true,
    );
  }
  if (pcgw) {
    if (pcgw.api.length > 0) {
      add("pcgw-api", t("pcgw.chip.api"), <span className="mono">{pcgw.api.map((a) => t(`pcgw.api.${a}`)).join(", ")}</span>);
    }
    for (const k of PCGW_TRI) {
      if (pcgw[k] !== "unknown") add(`pcgw-${k}`, t(`pcgw.chip.${k}`), <span className="mono">{t(`pcgw.tri.${pcgw[k]}`)}</span>);
    }
    if (pcgw.config.length > 0) add("pcgw-config", t("pcgw.config"), <Paths gameId={game.id} kind="config" list={pcgw.config} dir={game.installDir || null} readOnly={readOnly} />, true);
    if (pcgw.saves.length > 0) add("pcgw-saves", t("pcgw.saves"), <Paths gameId={game.id} kind="saves" list={pcgw.saves} dir={game.installDir || null} readOnly={readOnly} />, true);
  }
  return rows;
}

/** Os links como placas só de ícone (o nome aparece numa etiqueta ao passar o mouse ou focar). */
function SiteLinks({ links }: { links: Link[] }) {
  return (
    <span className="site-links">
      {links.map((l, i) => {
        const site = siteOf(l.url);
        const name = linkName(l);
        return (
          <button
            key={`${i}-${l.url}`}
            type="button"
            className="site-ic"
            style={{ "--brand": site.color } as CSSProperties}
            data-tip={name}
            aria-label={name}
            onClick={() => void openExternal(l.url)}
          >
            <SiteIcon site={site} />
          </button>
        );
      })}
    </span>
  );
}

/** `04 DADOS`: links em placas primeiro, depois as linhas. */
export default function DataBlock({ game, edit }: { game: GameDetail; edit?: GameEdit }) {
  const t = useT();
  const rows = useDataRows(game, edit);
  const links = gameLinks(game.name, edit?.links ?? [], usePcgw(game.id).data?.data?.links);
  return (
    <section>
      <SectionTitle n="04">{t("section.data")}</SectionTitle>
      <dl className="data-list">
        {links.length > 0 && (
          <Row label={t("data.links")} className="links-row">
            <SiteLinks links={links} />
          </Row>
        )}
        {rows.map((r) => (
          <Row key={r.key} label={r.label}>
            {r.value}
          </Row>
        ))}
      </dl>
    </section>
  );
}
