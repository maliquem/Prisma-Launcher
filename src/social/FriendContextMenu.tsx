import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { useGames } from "../data/queries";
import {
  pickSharePaths,
  socialBlock,
  socialInviteGroup,
  socialInvitePrisma,
  socialPeerAddrs,
  socialRemove,
  socialRemoveFromGroup,
  socialRequestStream,
  socialSetPeerAddrs,
  socialShareFiles,
  socialVoiceSetPeerMuted,
  socialVoiceSetVolume,
} from "../data/social/api";
import { useSocialSettings } from "../data/social/queries";
import type { Conversation, Friend, PresenceView, ShareAccess } from "../data/social/types";
import { joinVoice } from "../data/social/voice";
import { useConfirm } from "../desktop/edit/ConfirmDialog";
import DialogFrame from "../desktop/edit/DialogFrame";
import Button from "../ui/Button";
import ContextMenu, { type MenuEntry } from "../ui/ContextMenu";
import { LinkIcon } from "../ui/icons";
import { useErrorToast, useToast } from "../ui/Toast";
import {
  BlockIcon,
  FilesIcon,
  HeadIcon,
  MicOffIcon,
  MsgIcon,
  PadIcon,
  UserMinusIcon,
  UsersIcon,
} from "./icons";

export interface FriendMenuTarget {
  nodeId: string;
  name: string;
  x: number;
  y: number;
  /** Quando aberto a partir de um grupo (permite remover se for dono). */
  groupConv?: Conversation;
}

type Props = {
  target: FriendMenuTarget | null;
  me: string;
  friends: Friend[];
  convs: Conversation[];
  presence: Record<string, PresenceView>;
  onClose: () => void;
  onOpenConv?: (conv: string) => void;
  onOpenVoice?: (conv: string) => void;
  onViewGame?: (gameId: number) => void;
};

const VOL_PRESETS = [0.5, 1, 1.5, 2, 2.5, 3];

/**
 * Menu de contexto (botão direito) sobre um amigo na lista, na chamada de voz ou na lista de membros de um grupo.
 * Inclui volume (0–300%), mudo local, pedir para assistir/jogar junto, enviar arquivo/pasta exclusivo,
 * convidar para transmissão (Assistir/Jogar junto), voz, grupos, ver jogo na biblioteca, IP/VPN, remover e bloquear.
 */
export function FriendContextMenu({
  target,
  me,
  friends,
  convs,
  presence,
  onClose,
  onOpenConv,
  onOpenVoice,
  onViewGame,
}: Props) {
  const t = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const fail = useErrorToast();
  const settings = useSocialSettings().data;
  const games = useGames().data ?? [];
  const [confirm, confirmDialog] = useConfirm();
  const [volOpen, setVolOpen] = useState<{ nodeId: string; name: string } | null>(null);
  const [volPct, setVolPct] = useState(100);
  const [ipTarget, setIpTarget] = useState<{ nodeId: string; name: string } | null>(null);
  const [ipText, setIpText] = useState("");
  const [ipSaving, setIpSaving] = useState(false);
  const [ipErr, setIpErr] = useState("");

  useEffect(() => {
    if (!ipTarget) return;
    setIpErr("");
    void socialPeerAddrs(ipTarget.nodeId)
      .then((list) => setIpText(list.join("\n")))
      .catch((e) => setIpErr(errorText(e)));
  }, [ipTarget]);

  const directConv = target
    ? convs.find((c) => c.kind === "direct" && c.members.includes(target.nodeId))
    : undefined;
  const friend = target ? friends.find((f) => f.nodeId === target.nodeId) : undefined;
  const isFriend = friend?.state === "friend";
  const pres = target ? presence[target.nodeId] : undefined;
  const playingGame = pres?.online && pres.game ? pres.game : null;
  const ownedGame = playingGame
    ? games.find((g) => g.name.toLowerCase() === playingGame.toLowerCase())
    : undefined;
  const ownedGroups = target
    ? convs.filter((c) => c.kind === "group" && c.owner === me && !c.members.includes(target.nodeId))
    : [];
  const curVol = target ? (settings?.volumes?.[target.nodeId] ?? 1) : 1;
  const curMuted = target ? !!settings?.peerMutes?.[target.nodeId] : false;

  const setVolume = (nodeId: string, v: number) => {
    void socialVoiceSetVolume(nodeId, v)
      .then(() => qc.invalidateQueries({ queryKey: keys.social.settings }))
      .catch(fail);
  };

  const toggleMute = (nodeId: string, muted: boolean) => {
    void socialVoiceSetPeerMuted(nodeId, muted)
      .then(() => qc.invalidateQueries({ queryKey: keys.social.settings }))
      .catch(fail);
  };

  const requestStream = (nodeId: string, mode: ShareAccess, game: string | null) => {
    void socialRequestStream(nodeId, mode, game)
      .then(() => toast.show(t("social.ctx.requestSent")))
      .catch(fail);
  };

  const sendExclusiveFile = async (nodeId: string, convId: string, directory: boolean) => {
    try {
      const paths = await pickSharePaths(directory);
      if (!paths.length) return;
      await socialShareFiles(convId, paths, nodeId);
      void qc.invalidateQueries({ queryKey: keys.social.messages(convId) });
      toast.show(t("social.file.sentExclusive"));
    } catch (e) {
      fail(e);
    }
  };

  const inviteStream = (convId: string, mode: ShareAccess) => {
    void socialInvitePrisma(convId, mode)
      .then(() => toast.show(t("social.ctx.inviteSent")))
      .catch(fail);
  };

  const copyId = (nodeId: string) => {
    void navigator.clipboard
      .writeText(nodeId)
      .then(() => toast.show(t("social.ctx.copiedId")))
      .catch(() => {});
  };

  const dropFriend = async (kind: "remove" | "block", nodeId: string, name: string) => {
    const ok = await confirm({
      title: t(`social.drop.${kind}.title`, { name }),
      message: t(`social.drop.${kind}.body`, { name }),
      confirmLabel: t(`social.drop.${kind}`),
    });
    if (!ok) return;
    try {
      await (kind === "block" ? socialBlock : socialRemove)(nodeId);
    } catch (e) {
      fail(e);
    }
  };

  const removeFromGroup = async (convId: string, nodeId: string, name: string) => {
    const ok = await confirm({
      title: t("social.group.removeTitle"),
      message: t("social.group.removeBody", { name }),
      confirmLabel: t("social.group.removeConfirm"),
    });
    if (!ok) return;
    try {
      await socialRemoveFromGroup(convId, nodeId);
      void qc.invalidateQueries({ queryKey: keys.social.conversations });
    } catch (e) {
      fail(e);
    }
  };

  const saveIps = async () => {
    if (!ipTarget) return;
    setIpErr("");
    setIpSaving(true);
    const addrs = ipText
      .split(/[\n\r,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await socialSetPeerAddrs(ipTarget.nodeId, addrs);
      setIpTarget(null);
    } catch (e) {
      setIpErr(errorText(e));
    } finally {
      setIpSaving(false);
    }
  };

  const entries: MenuEntry[] = target
    ? [
        directConv && onOpenConv
          ? {
              label: t("social.ctx.openChat"),
              icon: <MsgIcon />,
              main: true,
              onSelect: () => onOpenConv(directConv.id),
            }
          : null,
        directConv
          ? {
              label: t("social.ctx.joinVoice"),
              icon: <HeadIcon />,
              onSelect: () => {
                void joinVoice(directConv.id).catch(fail);
                onOpenVoice?.(directConv.id);
              },
            }
          : null,
        "-",
        {
          label: t("social.ctx.volume"),
          icon: <HeadIcon />,
          value: `${Math.round(curVol * 100)}%`,
          sub: [
            {
              label: t("social.ctx.volumeAdjust"),
              value: `${Math.round(curVol * 100)}%`,
              onSelect: () => {
                setVolPct(Math.round(curVol * 100));
                setVolOpen({ nodeId: target.nodeId, name: target.name });
              },
            },
            "-",
            ...VOL_PRESETS.map((v) => ({
              label: `${Math.round(v * 100)}%`,
              radio: true,
              checked: Math.round(curVol * 100) === Math.round(v * 100),
              onSelect: () => setVolume(target.nodeId, v),
            })),
          ],
        },
        {
          label: t(curMuted ? "social.ctx.unmuteFriend" : "social.ctx.muteFriend"),
          icon: <MicOffIcon />,
          checked: curMuted,
          onSelect: () => toggleMute(target.nodeId, !curMuted),
        },
        "-",
        isFriend
          ? {
              label: t("social.ctx.requestWatch"),
              icon: <PadIcon />,
              disabled: !pres?.online,
              onSelect: () => requestStream(target.nodeId, "watch", playingGame),
            }
          : null,
        isFriend
          ? {
              label: t("social.ctx.requestPlay"),
              icon: <PadIcon />,
              disabled: !pres?.online,
              onSelect: () => requestStream(target.nodeId, "play", playingGame),
            }
          : null,
        directConv
          ? {
              label: t("social.ctx.inviteMyStream"),
              icon: <PadIcon />,
              sub: [
                {
                  label: t("social.share.watchMode"),
                  onSelect: () => inviteStream(directConv.id, "watch"),
                },
                {
                  label: t("social.share.playMode"),
                  onSelect: () => inviteStream(directConv.id, "play"),
                },
              ],
            }
          : null,
        directConv
          ? {
              label: t("social.ctx.sendExclusive"),
              icon: <FilesIcon />,
              sub: [
                {
                  label: t("social.file.pickFile"),
                  onSelect: () => void sendExclusiveFile(target.nodeId, directConv.id, false),
                },
                {
                  label: t("social.file.pickFolder"),
                  onSelect: () => void sendExclusiveFile(target.nodeId, directConv.id, true),
                },
              ],
            }
          : null,
        "-",
        ownedGame && onViewGame
          ? {
              label: t("social.ctx.viewInLibrary", { game: ownedGame.name }),
              onSelect: () => onViewGame(ownedGame.id),
            }
          : null,
        isFriend && ownedGroups.length > 0
          ? {
              label: t("social.ctx.inviteGroup"),
              icon: <UsersIcon />,
              sub: ownedGroups.map((g) => ({
                label: g.name,
                onSelect: () =>
                  void socialInviteGroup(g.id, target.nodeId)
                    .then(() => toast.show(t("social.group.invited")))
                    .catch(fail),
              })),
            }
          : null,
        target.groupConv && target.groupConv.owner === me && target.nodeId !== me
          ? {
              label: t("social.group.removeConfirm"),
              icon: <UserMinusIcon />,
              danger: true,
              onSelect: () => void removeFromGroup(target.groupConv!.id, target.nodeId, target.name),
            }
          : null,
        isFriend
          ? {
              label: t("social.conv.peerAddrs"),
              icon: <LinkIcon />,
              onSelect: () => setIpTarget({ nodeId: target.nodeId, name: target.name }),
            }
          : null,
        {
          label: t("social.ctx.copyId"),
          onSelect: () => copyId(target.nodeId),
        },
        "-",
        isFriend
          ? {
              label: t("social.drop.remove"),
              icon: <UserMinusIcon />,
              danger: true,
              onSelect: () => void dropFriend("remove", target.nodeId, target.name),
            }
          : null,
        isFriend
          ? {
              label: t("social.drop.block"),
              icon: <BlockIcon />,
              danger: true,
              onSelect: () => void dropFriend("block", target.nodeId, target.name),
            }
          : null,
      ]
    : [];

  return (
    <>
      {target && (
        <ContextMenu
          x={target.x}
          y={target.y}
          head={target.name}
          label={target.name}
          entries={entries}
          onClose={onClose}
        />
      )}
      {volOpen && (
        <DialogFrame
          title={t("social.set.voiceVolumeOf", { name: volOpen.name })}
          onClose={() => setVolOpen(null)}
        >
          <div className="vol-dlg">
            <input
              type="range"
              min={0}
              max={300}
              step={5}
              value={volPct}
              aria-label={t("social.set.voiceVolumeOf", { name: volOpen.name })}
              onChange={(e) => {
                const next = Number(e.target.value);
                setVolPct(next);
                setVolume(volOpen.nodeId, next / 100);
              }}
            />
            <span className="mono vol-dlg-num">{volPct}%</span>
          </div>
          <div className="dlg-acts">
            <Button size="sm" variant="outline" onClick={() => { setVolPct(100); setVolume(volOpen.nodeId, 1); }}>
              100%
            </Button>
            <Button size="sm" variant="solid" onClick={() => setVolOpen(null)}>
              {t("common.close")}
            </Button>
          </div>
        </DialogFrame>
      )}
      {ipTarget && (
        <DialogFrame title={t("social.conv.peerAddrs")} onClose={() => setIpTarget(null)}>
          <div className="ip-dlg">
            <p className="hint">{t("social.conv.peerAddrsHint", { name: ipTarget.name })}</p>
            <textarea
              className="field set-url-area"
              rows={4}
              spellCheck={false}
              placeholder={"10.147.20.15:45123\n192.168.1.40:45123"}
              value={ipText}
              onChange={(e) => setIpText(e.target.value)}
            />
            {ipErr && (
              <p className="err-text" role="alert">
                {ipErr}
              </p>
            )}
            <div className="dlg-acts">
              <Button size="sm" variant="ghost" onClick={() => setIpTarget(null)}>
                {t("common.cancel")}
              </Button>
              <Button size="sm" variant="solid" disabled={ipSaving} onClick={() => void saveIps()}>
                {t("common.save")}
              </Button>
            </div>
          </div>
        </DialogFrame>
      )}
      {confirmDialog}
    </>
  );
}
