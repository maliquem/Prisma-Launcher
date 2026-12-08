import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatRelativeDay } from "../data/format";
import { getLang, useT } from "../data/i18n";
import { keys } from "../data/keys";
import { usePrisma } from "../data/queries";
import { socialMessages } from "../data/social/api";
import { useUnread } from "../data/social/events";
import type { Delivery, MessageRow } from "../data/social/types";
import LoadError from "../ui/LoadError";
import { Avatar } from "./Avatar";
import { FileShareCard } from "./FileShareCard";
import { useGameArt } from "./GameArt";
import { InviteCard } from "./InviteCard";
import { CheckIcon, ChecksIcon, ClockIcon } from "./icons";

export type ListItem =
  | { kind: "day"; at: number }
  | { kind: "new"; n: number }
  | { kind: "msg"; row: MessageRow; mine: boolean; cont: boolean; last: boolean };

const dayOf = (at: number) => new Date(at * 1000).toDateString();

/**
 * Divisor a cada dia novo; seguidas do mesmo autor no mesmo dia viram grupo (convite quebra o grupo).
 * `unread` põe o "N novas" antes das últimas N mensagens (ou antes de `from`, a primeira não lida guardada ao abrir). `last` marca a última de cada grupo.
 */
export function buildRows(rows: MessageRow[], me: string, unread = 0, from?: string | null): ListItem[] {
  const out: ListItem[] = [];
  const newAt = !unread
    ? -1
    : from
      ? rows.findIndex(([m]) => m.id === from)
      : unread < rows.length
        ? rows.length - unread
        : -1;
  let lastDay = "";
  let lastAuthor: string | null = null;
  rows.forEach((row, i) => {
    const [m] = row;
    const day = dayOf(m.at);
    if (day !== lastDay) {
      out.push({ kind: "day", at: m.at });
      lastDay = day;
      lastAuthor = null;
    }
    if (i === newAt) {
      out.push({ kind: "new", n: unread });
      lastAuthor = null;
    }
    const card = m.kind.type === "invite" || m.kind.type === "fileShare";
    out.push({ kind: "msg", row, mine: m.author === me, cont: !card && lastAuthor === m.author, last: true });
    lastAuthor = card ? null : m.author;
  });
  out.forEach((it, i) => {
    const next = out[i + 1];
    if (it.kind === "msg") it.last = !(next?.kind === "msg" && next.cont);
  });
  return out;
}

/** Um estado para a mensagem toda: algum na fila → fila; todos entregues → entregue; senão enviada. */
function overall(rcpt: [string, Delivery][]): { state: Delivery; waiting: string[] } | null {
  if (!rcpt.length) return null;
  const waiting = rcpt.filter(([, s]) => s === "queued").map(([p]) => p);
  if (waiting.length) return { state: "queued", waiting };
  return { state: rcpt.every(([, s]) => s === "delivered") ? "delivered" : "sent", waiting };
}

function Status({ rcpt, names }: { rcpt: [string, Delivery][]; names: Record<string, string> }) {
  const t = useT();
  const o = overall(rcpt);
  if (!o) return null;
  const label =
    o.state === "queued"
      ? o.waiting.length === 1
        ? t("social.state.queuedFor", { name: names[o.waiting[0]] ?? "?" })
        : t("social.state.queued")
      : t(o.state === "delivered" ? "social.state.delivered" : "social.state.sent");
  const icon = o.state === "queued" ? <ClockIcon /> : o.state === "delivered" ? <ChecksIcon /> : <CheckIcon />;
  const cls = o.state === "queued" ? "stt q" : o.state === "delivered" ? "stt ok" : "stt";
  return (
    <span className={cls} data-s={o.state} key={o.state}>
      {icon}
      {label}
    </span>
  );
}

const hhmm = (at: number) =>
  new Date(at * 1000).toLocaleTimeString(getLang(), { hour: "2-digit", minute: "2-digit" });

type ViewProps = {
  rows: MessageRow[];
  me: string;
  names: Record<string, string>;
  size?: "desk" | "tv";
  prismaInstalled: boolean;
  /** Ids que chegaram agora e entram com animação. */
  fresh?: Set<string>;
  /** Conversa em grupo: o nome de quem fala aparece no começo de cada grupo. */
  group?: boolean;
  /** Quantas mensagens novas havia ao abrir (divisor "N novas"). */
  unread?: number;
  /** A primeira não lida de quando abriu: o divisor fica nela mesmo com mensagens novas embaixo. */
  unreadFrom?: string | null;
  /** Arte do jogo do convite. */
  art?: (game: string | null | undefined) => string | null;
};

/** A lista desenhada, sem buscar nada: bolhas, fotinha na última de cada grupo e hora + estado embaixo. */
export function MessageView({ rows, me, names, size = "desk", prismaInstalled, fresh, group, unread, unreadFrom, art }: ViewProps) {
  const t = useT();
  const now = Date.now() / 1000;
  const avSize = size === "tv" ? 48 : 32;
  return (
    <>
      {buildRows(rows, me, unread, unreadFrom).map((it) => {
        if (it.kind === "day") {
          return (
            <div className="day" key={`d${it.at}`}>
              {formatRelativeDay(it.at, now)}
            </div>
          );
        }
        if (it.kind === "new") {
          return (
            <div className="unr" key="new">
              {t("social.unreadNew", { count: it.n })}
            </div>
          );
        }
        const [m, rcpt] = it.row;
        const name = names[m.author] ?? t("social.unknown");
        const cls = ["m", it.mine && "me", !it.cont && "first", fresh?.has(m.id) && "fresh"];
        const rawCard =
          m.kind.type === "invite" ? (
            <InviteCard
              msg={m}
              from={name}
              mine={it.mine}
              prismaInstalled={prismaInstalled}
              artUrl={art?.(m.kind.game) ?? null}
            />
          ) : m.kind.type === "fileShare" ? (
            <FileShareCard msg={m} from={name} mine={it.mine} prismaInstalled={prismaInstalled} />
          ) : null;
        const cardInert =
          m.kind.type === "invite"
            ? it.mine || !prismaInstalled || !m.kind.link
            : m.kind.type === "fileShare"
              ? it.mine || !prismaInstalled
              : false;
        const body = rawCard ? (
          size === "tv" ? (
            <div
              className="tv-msg-card"
              data-f=""
              data-tv-card=""
              data-inert={cardInert ? "" : undefined}
              onClick={(e) => {
                // Evita disparo duplo quando o clique do mouse já atingiu o botão interno.
                if ((e.target as Element).closest("button")) e.stopPropagation();
              }}
            >
              {rawCard}
            </div>
          ) : (
            rawCard
          )
        ) : (
          <div className="bub">{m.text}</div>
        );
        return (
          <div className={cls.filter(Boolean).join(" ")} key={m.id}>
            {!it.mine && (
              <span className="avslot">
                {it.last && <Avatar decorative id={m.author} name={name} size={avSize} />}
              </span>
            )}
            <div className="mc">
              {!it.mine && group && !it.cont && <span className="who">{name}</span>}
              {body}
              {it.last && (
                <span className="meta">
                  <time>{hhmm(m.at)}</time>
                  {it.mine && <Status rcpt={rcpt} names={names} />}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}

type Props = {
  conv: string;
  me: string;
  names: Record<string, string>;
  size?: "desk" | "tv";
  group?: boolean;
};

/**
 * Mensagens da conversa (as 200 mais novas). Desce até o fim quando chega uma nova só se já estava
 * perto do fim ou se a mensagem é minha: quem rolou para ler as antigas não é puxado.
 * shortcut: sem "carregar mais antigas" depois das 200; criar paginação se pedirem o histórico inteiro.
 */
export function MessageList({ conv, me, names, size = "desk", group }: Props) {
  const t = useT();
  const q = useQuery({
    queryKey: keys.social.messages(conv),
    queryFn: () => socialMessages(conv, null, 200),
  });
  const prisma = usePrisma();
  const art = useGameArt();
  // As não lidas de quando a conversa abriu: abrir zera a contagem, o divisor fica.
  const unreadNow = useUnread()[conv] ?? 0;
  const [unread] = useState(unreadNow);
  const from = useRef<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string> | null>(null);
  const rows = q.data ?? [];
  if (from.current === null && unread > 0 && unread < rows.length) from.current = rows[rows.length - unread][0].id;

  // Só anima o que chegou depois da primeira leitura.
  const fresh = new Set<string>();
  if (seen.current) for (const [m] of rows) if (!seen.current.has(m.id)) fresh.add(m.id);
  useEffect(() => {
    if (q.data) seen.current = new Set(q.data.map(([m]) => m.id));
  }, [q.data]);

  const atEnd = useRef(true);
  const lastMine = rows.length > 0 && rows[rows.length - 1][0].author === me;
  useLayoutEffect(() => {
    const el = box.current;
    if (el && (atEnd.current || lastMine)) el.scrollTop = el.scrollHeight;
  }, [rows.length, lastMine]);

  return (
    <div
      className="msgs"
      ref={box}
      data-sy={size === "tv" ? "" : undefined}
      data-pad={size === "tv" ? "60" : undefined}
      role="log"
      aria-live="polite"
      onScroll={(e) => {
        const el = e.currentTarget;
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
    >
      {q.isError ? (
        <LoadError error={q.error} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 && !q.isPending ? (
        <p className="m-empty">{t("social.empty")}</p>
      ) : (
        <MessageView
          rows={rows}
          me={me}
          names={names}
          size={size}
          prismaInstalled={prisma.data?.installed ?? false}
          fresh={fresh}
          group={group}
          unread={unread}
          unreadFrom={from.current}
          art={art}
        />
      )}
    </div>
  );
}
