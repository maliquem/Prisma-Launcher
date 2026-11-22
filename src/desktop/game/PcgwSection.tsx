import { useEffect, useRef, useState } from "react";
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { usePcgw } from "../../data/queries";
import type { PcgwData, PcgwItem } from "../../data/types";
import Button from "../../ui/Button";
import Skeleton from "../../ui/Skeleton";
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

/** O Cloudflare pediu um clique: abre a janela do wiki para a pessoa passar; a consulta volta por pcgwChanged. */
function VerifyButton({ id, link }: { id: number; link?: boolean }) {
  const t = useT();
  const [pending, setPending] = useState(false);
  const verify = () => {
    setPending(true);
    Promise.resolve(api.verifyGamePcgw(id))
      .catch(() => {})
      .finally(() => setPending(false));
  };
  const label = t(pending ? "pcgw.verifying" : "pcgw.verifyButton");
  return link ? (
    <button type="button" className="pcgw-link" disabled={pending} onClick={verify}>
      {label}
    </button>
  ) : (
    <Button size="sm" disabled={pending} onClick={verify}>
      {label}
    </Button>
  );
}

/** Melhorias e problemas do jogo, do PCGamingWiki (Plano 18). HDR e shaders ficam nas opções do Prisma. */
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
  const failed = v.state === "blocked" || v.state === "error" || v.state === "verify";
  const verify = v.state === "verify";

  // O resultado volta pelo evento pcgwChanged; uma falha aqui já fica no estado guardado.
  const retry = () => Promise.resolve(api.refreshGamePcgw(id, true)).catch(() => {});

  let body;
  if (v.state === null) {
    body = <Skeleton height={64} />;
  } else if (!data) {
    body = (
      <div className="pcgw-empty" data-testid="pcgw-empty">
        <p>{t(`pcgw.${v.state === "not_found" ? "notFound" : v.state}`)}</p>
        <div className="pcgw-card-foot">
          {verify && <VerifyButton id={id} />}
          <Button variant="outline" size="sm" onClick={() => void api.openExternal(v.url)}>
            {t(v.state === "not_found" ? "pcgw.search" : "pcgw.open")}
          </Button>
          {failed && !verify && (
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
          {verify && (
            <>
              {" · "}
              <VerifyButton id={id} link />
            </>
          )}
        </p>
      </>
    );
  }

  return (
    <section className="pcgw-section" data-testid="pcgw-section">
      <SectionTitle n="05">{t("section.pcgw")}</SectionTitle>
      {body}
      <p className="pcgw-attr">{t("pcgw.attr")}</p>
    </section>
  );
}
