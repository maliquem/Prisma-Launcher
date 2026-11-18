import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { formatRelativeDay } from "../data/format";
import { useT } from "../data/i18n";
import { useUnread } from "../data/social/events";
import type { Conversation, Friend, PresenceView, Status } from "../data/social/types";
import { DUR, EASE_SMOOTH } from "../ui/motion";
import { Avatar } from "./Avatar";
import { PlusIcon } from "./icons";
import { dotOf, myDot, photoOf, statusText } from "./presence";

type Presence = Record<string, PresenceView>;

/** Só amigos de verdade; online primeiro por nome, offline pelo visto mais recente. */
export function groupFriends(friends: Friend[], presence: Presence) {
  const list = friends.filter((f) => f.state === "friend");
  const byName = (a: Friend, b: Friend) => a.name.localeCompare(b.name);
  const online = list.filter((f) => presence[f.nodeId]?.online).sort(byName);
  const offline = list
    .filter((f) => !presence[f.nodeId]?.online)
    .sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0) || byName(a, b));
  return { online, offline };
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
};

const layout = { duration: DUR.medium, ease: EASE_SMOOTH };

/** Coluna da esquerda: eu, grupos, online e offline. A lista desliza quando alguém muda de seção. */
export function FriendList({ me, friends, presence, convs, selected, onOpen, onAdd, onNewGroup, onProfile }: Props) {
  const t = useT();
  const unread = useUnread();
  const { online, offline } = groupFriends(friends, presence);
  const pulse = usePulse(online.map((f) => f.nodeId));
  const groups = convs.filter((c) => c.kind === "group");
  const names: Record<string, string> = Object.fromEntries(friends.map((f) => [f.nodeId, f.name]));
  const avatars = Object.fromEntries(friends.map((f) => [f.nodeId, f.avatar]));
  const now = Date.now() / 1000;

  const count = (conv?: string) => {
    const n = conv ? unread[conv] : 0;
    return n ? (
      <span className="ct" role="img" aria-label={t("social.unreadCount", { n })}>
        {n > 99 ? "99+" : n}
      </span>
    ) : null;
  };

  const sub = (f: Friend) => {
    const p = presence[f.nodeId];
    if (p?.online) {
      return <small className={p.game ? "g" : undefined}>{statusText(p, t("social.list.inLauncher"), t)}</small>;
    }
    return (
      <small>
        {f.lastSeen ? t("social.list.seen", { when: formatRelativeDay(f.lastSeen, now) }) : t("social.list.offline")}
      </small>
    );
  };

  const row = (f: Friend, off: boolean) => {
    const conv = directWith(convs, f.nodeId)?.id;
    return (
      <motion.button
        layout="position"
        transition={layout}
        type="button"
        key={f.nodeId}
        className={["fr", off && "off", conv && conv === selected && "sel"].filter(Boolean).join(" ")}
        aria-current={conv && conv === selected ? "true" : undefined}
        aria-disabled={!conv || undefined}
        onClick={() => conv && onOpen(conv)}
      >
        <Avatar
          decorative
          id={f.nodeId}
          name={f.name}
          photo={photoOf(f.avatar)}
          size={36}
          presence={dotOf(presence[f.nodeId])}
          className={pulse.has(f.nodeId) ? "pulse" : undefined}
        />
        <span className="nm">
          <b>{f.name}</b>
          {sub(f)}
        </span>
        {count(conv)}
      </motion.button>
    );
  };

  return (
    <aside className="side">
      <div className="mecard">
        <button
          type="button"
          className="me-btn"
          onClick={onProfile}
          aria-label={t("social.profile.edit")}
          title={t("social.profile.edit")}
        >
          <Avatar decorative id={me.nodeId} name={me.name} photo={photoOf(me.avatar)} size={40} presence={myDot(me.status)} />
          <span className="nm">
            <b>{me.name}</b>
            <small>
              {t(`social.status.${me.status ?? "online"}`)}
              {me.note ? ` · ${me.note}` : ""}
            </small>
          </span>
        </button>
        <button type="button" className="pill" onClick={onAdd}>
          <PlusIcon />
          {t("social.add.short")}
        </button>
      </div>
      <div className="flist">
        <div role="group" aria-label={t("social.list.groups")}>
          <div className="sec">
            <span>{t("social.list.groups")}</span>
            <button type="button" className="sec-add" aria-label={t("social.group.new")} onClick={onNewGroup}>
              <PlusIcon />
            </button>
          </div>
          {groups.map((g) => (
            <motion.button
              layout="position"
              transition={layout}
              type="button"
              key={g.id}
              className={`fr${g.id === selected ? " sel" : ""}`}
              aria-current={g.id === selected ? "true" : undefined}
              onClick={() => onOpen(g.id)}
            >
              <span className="stack">
                {g.members
                  .filter((m) => m !== me.nodeId)
                  .slice(0, 3)
                  .map((m) => (
                    <Avatar key={m} id={m} name={names[m] ?? "?"} photo={photoOf(avatars[m])} size={26} />
                  ))}
              </span>
              <span className="nm">
                <b>{g.name}</b>
                <small>{t("social.list.members", { n: g.members.length })}</small>
              </span>
              {count(g.id)}
            </motion.button>
          ))}
        </div>
        <div role="group" aria-label={t("social.list.onlineSec")}>
          <div className="sec">
            <span>{t("social.list.onlineSec")}</span>
            <span>{online.length}</span>
          </div>
          {online.map((f) => row(f, false))}
        </div>
        <div role="group" aria-label={t("social.list.offlineSec")}>
          <div className="sec">
            <span>{t("social.list.offlineSec")}</span>
            <span>{offline.length}</span>
          </div>
          {offline.map((f) => row(f, true))}
        </div>
      </div>
    </aside>
  );
}
