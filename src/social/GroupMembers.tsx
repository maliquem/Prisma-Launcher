import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type MouseEvent } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { socialInviteGroup, socialRemoveFromGroup } from "../data/social/api";
import type { Conversation, Friend, PresenceView } from "../data/social/types";
import Button from "../ui/Button";
import { useConfirm } from "../desktop/edit/ConfirmDialog";
import { Avatar } from "./Avatar";
import { CheckIcon, UserMinusIcon, UserPlusIcon } from "./icons";
import { dotOf, photoOf, viaLabel } from "./presence";

type Props = {
  conv: Conversation;
  me: string;
  friends: Friend[];
  names: Record<string, string>;
  presence?: Record<string, PresenceView>;
  maxGroup: number;
  onMemberContextMenu?: (nodeId: string, name: string, e: MouseEvent) => void;
};

/** Gestão de membros de um grupo existente: ver todos, convidar amigos e remover se for dono. */
export function GroupMembers({ conv, me, friends, names, presence = {}, maxGroup, onMemberContextMenu }: Props) {
  const t = useT();
  const qc = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const [invited, setInvited] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    setInvited((s) => {
      if (s.size === 0) return s;
      const next = new Set([...s].filter((id) => !conv.members.includes(id)));
      return next.size === s.size ? s : next;
    });
  }, [conv.members]);
  const isOwner = conv.owner === me;
  const full = conv.members.length >= maxGroup;
  const candidates = friends.filter((f) => f.state === "friend" && !conv.members.includes(f.nodeId));

  const invite = useMutation({
    mutationFn: (nodeId: string) => socialInviteGroup(conv.id, nodeId),
    onSuccess: (_, nodeId) => {
      setInvited((s) => new Set(s).add(nodeId));
    },
  });

  const remove = useMutation({
    mutationFn: (nodeId: string) => socialRemoveFromGroup(conv.id, nodeId),
    onSuccess: (_, nodeId) => {
      setInvited((s) => {
        if (!s.has(nodeId)) return s;
        const next = new Set(s);
        next.delete(nodeId);
        return next;
      });
      void qc.invalidateQueries({ queryKey: keys.social.conversations });
    },
  });

  const askRemove = async (nodeId: string, label: string) => {
    const ok = await confirm({
      title: t("social.group.removeTitle"),
      message: t("social.group.removeBody", { name: label }),
      confirmLabel: t("social.group.removeConfirm"),
    });
    if (ok) remove.mutate(nodeId);
  };

  const photo = (id: string) => photoOf(friends.find((f) => f.nodeId === id)?.avatar);
  const err = invite.error ?? remove.error;

  return (
    <div className="grp-mgr">
      <div className="grp-sec">
        <span className="flabel">{t("social.group.count", { n: conv.members.length, max: maxGroup })}</span>
        <ul className="grp-ml">
          {conv.members.map((m) => {
            const p = presence[m];
            const label = m === me ? t("social.voice.you") : (names[m] ?? t("social.unknown"));
            const via = p?.online ? viaLabel(p.via, t) : null;
            return (
              <li
                key={m}
                className="grp-mr"
                onContextMenu={
                  m !== me && onMemberContextMenu
                    ? (e) => {
                        e.preventDefault();
                        onMemberContextMenu(m, label, e);
                      }
                    : undefined
                }
              >
                <Avatar decorative id={m} name={label} photo={photo(m)} size={32} presence={m === me ? "on" : dotOf(p)} />
                <div className="grp-mi">
                  <span className="grp-mn">
                    <b>{label}</b>
                    {conv.owner === m && <span className="grp-tag">{t("social.group.owner")}</span>}
                  </span>
                  {m !== me && (
                    <small className="grp-ms">
                      {p?.online ? (via ? `${t("social.list.online")} · ${t("social.via.short", { via })}` : t("social.list.online")) : t("social.list.offline")}
                    </small>
                  )}
                </div>
                {isOwner && m !== me && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="danger"
                    disabled={remove.isPending}
                    aria-label={t("social.group.removeMember", { name: label })}
                    title={t("social.group.removeMember", { name: label })}
                    onClick={() => void askRemove(m, label)}
                  >
                    <UserMinusIcon />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {isOwner ? (
        <div className="grp-sec">
          <span className="flabel">{t("social.group.inviteTitle")}</span>
          {full && <p className="hint">{t("social.group.full")}</p>}
          {candidates.length ? (
            <ul className="grp-ml">
              {candidates.map((f) => {
                const sent = invited.has(f.nodeId);
                return (
                  <li key={f.nodeId} className="grp-mr">
                    <Avatar
                      decorative
                      id={f.nodeId}
                      name={f.name}
                      photo={photoOf(f.avatar)}
                      size={32}
                      presence={dotOf(presence[f.nodeId])}
                    />
                    <div className="grp-mi">
                      <span className="grp-mn">
                        <b>{f.name}</b>
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant={sent ? "ghost" : "outline"}
                      disabled={full || sent || invite.isPending}
                      onClick={() => invite.mutate(f.nodeId)}
                    >
                      {sent ? <CheckIcon /> : <UserPlusIcon />}
                      {sent ? t("social.group.invited") : t("social.group.inviteBtn")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="hint">{t("social.group.noMoreFriends")}</p>
          )}
        </div>
      ) : (
        <p className="hint">{t("social.group.ownerOnlyHint")}</p>
      )}

      {err && (
        <p className="err-line" role="alert">
          {errorText(err, t)}
        </p>
      )}
      {confirmDialog}
    </div>
  );
}
