import { motion } from "motion/react";
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { formatRelativeDay } from "../data/format";
import { useT } from "../data/i18n";
import { useUnread } from "../data/social/events";
import type { Conversation, Friend, PresenceView, Status } from "../data/social/types";
import Button from "../ui/Button";
import Skeleton from "../ui/Skeleton";
import { DUR, EASE_SMOOTH } from "../ui/motion";
import { Avatar } from "./Avatar";
import { GameArt, useGameArt } from "./GameArt";
import { FilesIcon, HeadIcon, PencilIcon, UserPlusIcon, UsersIcon } from "./icons";
import { dotOf, myDot, photoOf, playedFor, statusText, viaLabel } from "./presence";
import { RequestsButton } from "./Requests";
import { VoiceSettingsDialog } from "./voice/VoiceSettingsDialog";

type Presence = Record<string, PresenceView>;

/**
 * Só amigos de verdade: jogando e online por nome, offline pelo visto mais recente.
 * `online` não repete quem está jogando.
 */
export function groupFriends(friends: Friend[], presence: Presence) {
  const list = friends.filter((f) => f.state === "friend");
  const byName = (a: Friend, b: Friend) => a.name.localeCompare(b.name);
  const on = list.filter((f) => presence[f.nodeId]?.online).sort(byName);
  const playing = on.filter((f) => presence[f.nodeId]?.game);
  const online = on.filter((f) => !presence[f.nodeId]?.game);
  const offline = list
    .filter((f) => !presence[f.nodeId]?.online)
    .sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0) || byName(a, b));
  return { playing, online, offline };
}

/** A conversa direta com esse amigo. */
export const directWith = (convs: Conversation[], nodeId: string) =>
  convs.find((c) => c.kind === "direct" && c.members.includes(nodeId));

/** Quem passou de offline para online desde a última renderização ganha um pulso na fotinha. */
function usePulse(online: string[]): Set<string> {
  const prev = useRef<Set<string> | null>(null);
  const [pulse, setPulse] = useState<Set<string>>(new Set());
  const key = online.join(",");
  useEffect(() => {
    const now = new Set(online);
    if (prev.current) {
      const before = prev.current;
      setPulse((p) => {
        const next = new Set([...p].filter((id) => now.has(id)));
        for (const id of now) if (!before.has(id)) next.add(id);
        return next;
      });
    }
    prev.current = now;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return pulse;
}

type Props = {
  me: { nodeId: string; name: string; status?: Status | null; note?: string | null; avatar?: string | null };
  friends: Friend[];
  presence: Presence;
  convs: Conversation[];
  selected: string | null;
  onOpen: (conv: string) => void;
  onAdd: () => void;
  onNewGroup: () => void;
  /** Abre o editor do meu perfil. */
  onProfile?: () => void;
  /** Abre o diálogo dos pedidos. */
  onRequests?: () => void;
  /** A lista ainda está chegando: linhas de carregamento no lugar. */
  loading?: boolean;
  /** Entrada rápida de Arquivos P2P quando o Prisma anuncia `cap::FILES`. */
  files?: { active: boolean; activeCount: number; selected: boolean; onOpen: () => void };
  /** Menu de contexto (botão direito) em um amigo. */
  onFriendContextMenu?: (f: Friend, e: MouseEvent) => void;
};

const layout = { duration: DUR.medium, ease: EASE_SMOOTH };
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** Coluna da esquerda (Vitrine): eu, atalhos, pedidos e as seções. A lista desliza quando alguém muda de seção. */
export function FriendList({
  me,
  friends,
  presence,
  convs,
  selected,
  onOpen,
  onAdd,
  onNewGroup,
  onProfile,
  onRequests,
  loading = false,
  files,
  onFriendContextMenu,
}: Props) {
  const t = useT();
  const unread = useUnread();
  const art = useGameArt();
  const [voiceOpen, setVoiceOpen] = useState(false);
  const { playing, online, offline } = groupFriends(friends, presence);
  const pulse = usePulse([...playing, ...online].map((f) => f.nodeId));
  const groups = convs.filter((c) => c.kind === "group");
  const names: Record<string, string> = Object.fromEntries(friends.map((f) => [f.nodeId, f.name]));
  const avatars = Object.fromEntries(friends.map((f) => [f.nodeId, f.avatar]));
  const now = Date.now() / 1000;
  // Ordem de entrada das linhas (escalonada no CSS).
  let order = 0;
  const enter = () => ({ "data-in": "", style: { "--i": order++ } as CSSProperties });

  const badge = (conv?: string) => {
    const n = conv ? unread[conv] : 0;
    return n ? (
      <span key={n} className="badge pop" role="img" aria-label={t("social.unreadCount", { n })}>
        {n > 99 ? "99+" : n}
      </span>
    ) : null;
  };

  const sub = (f: Friend) => {
    const p = presence[f.nodeId];
    const via = p?.online ? viaLabel(p.via, t) : null;
    const withVia = (s: string) => (via ? `${s} · ${t("social.via.short", { via })}` : s);
    if (p?.online && p.game) {
      const time = playedFor(p.since, now);
      return withVia(`${t("social.list.playing", { game: p.game })}${time ? ` · ${time}` : ""}`);
    }
    if (p?.online) return withVia(statusText(p, t("social.list.inLauncher"), t));
    return f.lastSeen ? t("social.list.seen", { when: formatRelativeDay(f.lastSeen, now) }) : t("social.list.offline");
  };

  const row = (f: Friend) => {
    const p = presence[f.nodeId];
    const game = p?.online ? p.game : null;
    const conv = directWith(convs, f.nodeId)?.id;
    const cur = !!conv && conv === selected;
    return (
      <li key={f.nodeId}>
        <motion.button
          layout="position"
          transition={layout}
          type="button"
          className={cx("a-row", game && "play", !p?.online && "off")}
          aria-current={cur ? "true" : undefined}
          aria-disabled={!conv || undefined}
          onClick={() => conv && onOpen(conv)}
          onContextMenu={
            onFriendContextMenu
              ? (e) => {
                  e.preventDefault();
                  onFriendContextMenu(f, e);
                }
              : undefined
          }
          {...enter()}
        >
          {game && <GameArt game={game} url={art(game)} className="bgart" />}
          <Avatar
            decorative
            id={f.nodeId}
            name={f.name}
            photo={photoOf(f.avatar)}
            size={40}
            presence={dotOf(p)}
            className={pulse.has(f.nodeId) ? "pulse" : undefined}
          />
          <span className="tx">
            <b>{f.name}</b>
            <small>{sub(f)}</small>
          </span>
          {badge(conv)}
        </motion.button>
      </li>
    );
  };

  const groupRow = (g: Conversation) => {
    const others = g.members.filter((m) => m !== me.nodeId);
    const on = others.filter((m) => presence[m]?.online).length + 1;
    const play = others.filter((m) => presence[m]?.online && presence[m]?.game).length;
    const base = t("social.conv.groupSub", { n: g.members.length, on });
    return (
      <li key={g.id}>
        <motion.button
          layout="position"
          transition={layout}
          type="button"
          className="a-row"
          aria-current={g.id === selected ? "true" : undefined}
          onClick={() => onOpen(g.id)}
          {...enter()}
        >
          <span className="stack">
            {others.slice(0, 3).map((m) => (
              <Avatar key={m} id={m} name={names[m] ?? "?"} photo={photoOf(avatars[m])} size={30} />
            ))}
          </span>
          <span className="tx">
            <b>{g.name}</b>
            <small>{play ? `${base} · ${t("social.list.groupPlaying", { n: play })}` : base}</small>
          </span>
          {badge(g.id)}
        </motion.button>
      </li>
    );
  };

  const sec = (label: string, rows: ReactNode[]) =>
    rows.length ? (
      <div role="group" aria-label={label}>
        <div className="a-sec lbl">
          <span>{label}</span>
          <span>{rows.length}</span>
        </div>
        <ul className="a-sec-list">{rows}</ul>
      </div>
    ) : null;

  const any = playing.length + online.length + offline.length + groups.length > 0;
  return (
    <aside className="a-side-in">
      <button type="button" className="a-me" onClick={onProfile} aria-label={t("social.profile.edit")}>
        <Avatar decorative id={me.nodeId} name={me.name} photo={photoOf(me.avatar)} size={40} presence={myDot(me.status)} />
        <span className="nm">
          <b>{me.name}</b>
          <small>
            {t(`social.status.${me.status ?? "online"}`)}
            {me.note ? ` · ${me.note}` : ""}
          </small>
        </span>
        <PencilIcon />
      </button>
      <div className="a-tools">
        <Button size="sm" variant="outline" onClick={onAdd}>
          <UserPlusIcon />
          {t("social.add.short")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onNewGroup}>
          <UsersIcon />
          {t("social.group.new")}
        </Button>
        <Button size="sm" variant="ghost" aria-label={t("social.voice.settings")} onClick={() => setVoiceOpen(true)}>
          <HeadIcon />
          {t("social.set.voice")}
        </Button>
      </div>
      {files && (
        <button
          type="button"
          className="a-row a-files-nav"
          aria-current={files.selected ? "true" : undefined}
          onClick={files.onOpen}
        >
          <FilesIcon />
          <span className="tx">
            <b>{t("prisma.files.openPanel")}</b>
            <small>{t(files.active ? "prisma.files.on" : "prisma.files.off")}</small>
          </span>
          {files.activeCount > 0 && <span className="badge pop">{files.activeCount}</span>}
        </button>
      )}
      {onRequests && !loading && <RequestsButton friends={friends} onOpen={onRequests} />}
      <div className="a-list">
        {loading ? (
          Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="sk-row" aria-hidden>
              <Skeleton className="av0" />
              <span className="tx">
                <Skeleton width={`${55 + ((i * 17) % 35)}%`} />
                <Skeleton width={`${30 + ((i * 13) % 30)}%`} />
              </span>
            </div>
          ))
        ) : any ? (
          <>
            {sec(t("social.list.playingSec"), playing.map(row))}
            {sec(t("social.list.groups"), groups.map(groupRow))}
            {sec(t("social.list.onlineSec"), online.map(row))}
            {sec(t("social.list.offlineSec"), offline.map(row))}
          </>
        ) : (
          <p className="a-none">{t("social.list.empty")}</p>
        )}
      </div>
      <VoiceSettingsDialog open={voiceOpen} onClose={() => setVoiceOpen(false)} />
    </aside>
  );
}
