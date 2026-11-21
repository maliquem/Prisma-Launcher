import { useEffect, useRef } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useGame, usePcgw, usePrisma } from "../../data/queries";
import type { PcgwData, PcgwItem, PcgwTri } from "../../data/types";
import Button from "../../ui/Button";
import Skeleton from "../../ui/Skeleton";
import { useToast } from "../../ui/Toast";
import SectionTitle from "./SectionTitle";

const GROUPS = ["improvements", "fixed", "issues", "tweaks"] as const;
const CHIPS = ["windowed", "borderless", "ultrawide", "hdr", "fps", "controller"] as const;

const sectionUrl = (page: string, anchor: string) => `${page}#${anchor}`;

/** Um dado do wiki: o valor vem escrito (não só na cor). Desconhecido não aparece. */
function Chip({ label, value }: { label: string; value: string }) {
  return (
    <li className="pcgw-chip mono">
      {label} <b>{value}</b>
    </li>
  );
}

function HdrCard({ id, hdr }: { id: number; hdr: PcgwTri | null }) {
  const t = useT();
  const toast = useToast();
  const prisma = usePrisma().data;
  const byPrisma = useGame(id).data?.overrides["hdr.prisma"] === "1";
  const can = !!prisma?.connected && prisma.caps.includes("page.hdr");
  const note = byPrisma
    ? "pcgw.hdr.active"
    : hdr === "true"
      ? "pcgw.hdr.native"
      : hdr === "false"
        ? "pcgw.hdr.suggest"
        : "pcgw.hdr.unknown";
  return (
    <div className="pcgw-card">
      <h4 className="pcgw-card-title mono">{t("pcgw.hdr.title")}</h4>
      <p>{t(note)}</p>
      <div className="pcgw-card-foot">
        <Button
          variant="outline"
          size="sm"
          disabled={!can}
          onClick={() => api.prismaOpenPage("hdr").catch((e) => toast.show(errorText(e), { tone: "error" }))}
        >
          {t("pcgw.hdr.open")}
        </Button>
        {!can && <span className="pcgw-why">{t("pcgw.needsPrisma")}</span>}
      </div>
    </div>
  );
}

// shortcut: o Prisma ainda não tem mensagens de shader (ver o spec do Plano 18); aqui só abre o perfil do jogo.
function ShadersCard() {
  const t = useT();
  const toast = useToast();
  const prisma = usePrisma().data;
  const can = !!prisma?.connected && prisma.caps.includes("page.game_profile");
  return (
    <div className="pcgw-card">
      <h4 className="pcgw-card-title mono">{t("pcgw.shaders.title")}</h4>
      <p>{t("pcgw.shaders.soon")}</p>
      <div className="pcgw-card-foot">
        <Button
          variant="outline"
          size="sm"
          disabled={!can}
          onClick={() => api.prismaOpenPage("game_profile").catch((e) => toast.show(errorText(e), { tone: "error" }))}
        >
          {t("pcgw.shaders.open")}
        </Button>
        {!can && <span className="pcgw-why">{t("pcgw.needsPrisma")}</span>}
      </div>
    </div>
  );
}

function Group({ name, items, page }: { name: (typeof GROUPS)[number]; items: PcgwItem[]; page: string }) {
  const t = useT();
  if (items.length === 0) return null;
  return (
    <details className="pcgw-group">
      <summary>
        {t(`pcgw.group.${name}`)} <span className="pcgw-count mono">{items.length}</span>
      </summary>
      <ul>
        {items.map((it) => (
          <li key={it.anchor}>
            <a
              href={sectionUrl(page, it.anchor)}
              onClick={(e) => {
                e.preventDefault();
                void api.openExternal(sectionUrl(page, it.anchor));
              }}
            >
              {it.title}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Facts({ data }: { data: PcgwData }) {
  const t = useT();
  const chips = [
    ...data.api.map((a) => <Chip key={a} label={t("pcgw.chip.api")} value={t(`pcgw.api.${a}`)} />),
    ...CHIPS.filter((k) => data[k] !== "unknown").map((k) => (
      <Chip key={k} label={t(`pcgw.chip.${k}`)} value={t(`pcgw.tri.${data[k]}`)} />
    )),
  ];
  return chips.length === 0 ? null : <ul className="pcgw-chips">{chips}</ul>;
}

/** Melhorias e problemas do jogo, do PCGamingWiki (Plano 18), com o HDR e os shaders do Prisma. */
export default function PcgwSection({ id }: { id: number }) {
  const t = useT();
  const q = usePcgw(id);
  const asked = useRef<number | null>(null);
  const eligible = q.data?.eligible;

  useEffect(() => {
    if (!eligible || asked.current === id) return;
    asked.current = id;
    Promise.resolve(api.refreshGamePcgw(id, false)).catch(() => {});
  }, [id, eligible]);

  if (q.isPending || !q.data || !q.data.eligible) return null;
  const v = q.data;
  const data = v.data;
  const failed = v.state === "blocked" || v.state === "error";

  // O resultado volta pelo evento pcgwChanged; uma falha aqui já fica no estado guardado.
  const retry = () => Promise.resolve(api.refreshGamePcgw(id, true)).catch(() => {});

  let body;
  if (v.state === null) {
    body = <Skeleton height={64} />;
  } else if (!data) {
    body = (
      <div className="pcgw-empty" data-testid="pcgw-empty">
        <p>{t(v.state === "not_found" ? "pcgw.notFound" : v.state === "blocked" ? "pcgw.blocked" : "pcgw.error")}</p>
        <div className="pcgw-card-foot">
          <Button variant="outline" size="sm" onClick={() => void api.openExternal(v.url)}>
            {t(v.state === "not_found" ? "pcgw.search" : "pcgw.open")}
          </Button>
          {failed && (
            <Button variant="ghost" size="sm" onClick={() => void retry()}>
              {t("common.retry")}
            </Button>
          )}
        </div>
      </div>
    );
  } else {
    const any = GROUPS.some((g) => data.groups[g].length > 0);
    body = (
      <>
        <Facts data={data} />
        {!any && <p className="pcgw-none">{t("pcgw.none")}</p>}
        {GROUPS.map((g) => (
          <Group key={g} name={g} items={data.groups[g]} page={v.url} />
        ))}
        <p className="pcgw-foot">
          <button type="button" className="pcgw-link" onClick={() => void api.openExternal(v.url)}>
            {t("pcgw.open")}
          </button>
          {v.fetchedAt !== null && (
            <span className="mono">
              {" · "}
              {t(failed ? "pcgw.stale" : "pcgw.fetched", { date: new Date(v.fetchedAt * 1000).toLocaleDateString() })}
            </span>
          )}
        </p>
      </>
    );
  }

  return (
    <section className="pcgw-section" data-testid="pcgw-section">
      <SectionTitle n="04">{t("section.pcgw")}</SectionTitle>
      {body}
      <div className="pcgw-cards">
        <HdrCard id={id} hdr={data ? (data.hdr as PcgwTri) : null} />
        <ShadersCard />
      </div>
      <p className="pcgw-attr">{t("pcgw.attr")}</p>
    </section>
  );
}
