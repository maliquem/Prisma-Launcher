import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef } from "react";
import { formatRelativeDay } from "../data/format";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { usePrisma } from "../data/queries";
import { socialMessages } from "../data/social/api";
import type { Delivery, MessageRow } from "../data/social/types";
import { Avatar } from "./Avatar";
import { InviteCard } from "./InviteCard";
import { CheckIcon, ChecksIcon, ClockIcon } from "./icons";

export type ListItem =
  | { kind: "day"; at: number }
  | { kind: "msg"; row: MessageRow; mine: boolean; cont: boolean };

const dayOf = (at: number) => new Date(at * 1000).toDateString();

/** Divisor a cada dia novo; seguidas do mesmo autor no mesmo dia viram grupo (convite quebra o grupo). */
export function buildRows(rows: MessageRow[], me: string): ListItem[] {
  const out: ListItem[] = [];
  let lastDay = "";
  let lastAuthor: string | null = null;
  for (const row of rows) {
    const [m] = row;
    const day = dayOf(m.at);
    if (day !== lastDay) {
      out.push({ kind: "day", at: m.at });
      lastDay = day;
      lastAuthor = null;
    }
    const invite = m.kind.type === "invite";
    out.push({ kind: "msg", row, mine: m.author === me, cont: !invite && lastAuthor === m.author });
    lastAuthor = invite ? null : m.author;
  }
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
  return (
    <div className="st" data-s={o.state}>
      <span className="sw" key={o.state}>
        {icon}
        {label}
      </span>
    </div>
  );
}

const hhmm = (at: number) =>
  new Date(at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

type ViewProps = {
  rows: MessageRow[];
  me: string;
  names: Record<string, string>;
  size?: "desk" | "tv";
  prismaInstalled: boolean;
  /** Ids que chegaram agora e entram com animação. */
  fresh?: Set<string>;
};

/** A lista desenhada, sem buscar nada. */
export function MessageView({ rows, me, names, size = "desk", prismaInstalled, fresh }: ViewProps) {
  const t = useT();
  const now = Date.now() / 1000;
  const avSize = size === "tv" ? 52 : 34;
  return (
    <>
      {buildRows(rows, me).map((it) => {
        if (it.kind === "day") {
          return (
            <div className="day" key={`d${it.at}`}>
              {formatRelativeDay(it.at, now)}
            </div>
          );
        }
        const [m, rcpt] = it.row;
        const name = names[m.author] ?? t("social.unknown");
        const cls = ["row", it.mine && "mine", it.cont && "cont", fresh?.has(m.id) && "enter"];
        const body =
          m.kind.type === "invite" ? (
            <InviteCard msg={m} from={name} prismaInstalled={prismaInstalled} />
          ) : (
            <div className="bub">{m.text}</div>
          );
        return (
          <div className={cls.filter(Boolean).join(" ")} key={m.id}>
            <div className="rin">
              {it.mine ? (
                <div className="m">
                  <div className="mb">
                    {body}
                    <Status rcpt={rcpt} names={names} />
                  </div>
                </div>
              ) : (
                <div className="m">
                  {it.cont ? <span className="gap" /> : <Avatar id={m.author} name={name} size={avSize} />}
                  <div className="mb">
                    {!it.cont && (
                      <div className="who">
                        {name}
                        <time>{hhmm(m.at)}</time>
                      </div>
                    )}
                    {body}
                  </div>
                </div>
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
};

/** Mensagens da conversa (as 200 mais novas), rolando para o fim quando chega uma nova. */
export function MessageList({ conv, me, names, size = "desk" }: Props) {
  const t = useT();
  const q = useQuery({
    queryKey: keys.social.messages(conv),
    queryFn: () => socialMessages(conv, null, 200),
  });
  const prisma = usePrisma();
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string> | null>(null);
  const rows = q.data ?? [];

  // Só anima o que chegou depois da primeira leitura.
  const fresh = new Set<string>();
  if (seen.current) for (const [m] of rows) if (!seen.current.has(m.id)) fresh.add(m.id);
  useEffect(() => {
    if (q.data) seen.current = new Set(q.data.map(([m]) => m.id));
  }, [q.data]);

  useLayoutEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [rows.length]);

  return (
    <div className="msgs" ref={box} role="log" aria-live="polite">
      {rows.length === 0 && !q.isPending ? (
        <div className="empty">{t("social.empty")}</div>
      ) : (
        <MessageView
          rows={rows}
          me={me}
          names={names}
          size={size}
          prismaInstalled={prisma.data?.installed ?? false}
          fresh={fresh}
        />
      )}
    </div>
  );
}
