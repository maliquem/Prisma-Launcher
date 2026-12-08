import { AnimatePresence } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import {
  socialBlock,
  socialInvitePrisma,
  socialLeaveGroup,
  socialPeerAddrs,
  socialRemove,
  socialSetPeerAddrs,
} from "../data/social/api";
import { useTypers } from "../data/social/events";
import { useSocialStatus } from "../data/social/queries";
import type { Conversation as Conv, Friend, PresenceView, ShareAccess } from "../data/social/types";
import { Avatar } from "./Avatar";
import { dotOf, photoOf, playedFor, statusText, viaLabel } from "./presence";
import { GameArt, topGame, useGameArt } from "./GameArt";
import { GroupMembers } from "./GroupMembers";
import Button from "../ui/Button";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { Typing } from "./Typing";
import { joinVoice, useVoiceCall } from "../data/social/voice";
import { BlockIcon, DoorIcon, HeadIcon, PadIcon, UserMinusIcon, UsersIcon } from "./icons";
import { useErrorToast } from "../ui/Toast";
import Popover from "../ui/Popover";
import { LinkIcon, MoreIcon } from "../ui/icons";
import { useConfirm } from "../desktop/edit/ConfirmDialog";
import DialogFrame from "../desktop/edit/DialogFrame";

type Props = {
  conv: Conv;
  me: string;
  friends: Friend[];
  presence: Record<string, PresenceView>;
  names: Record<string, string>;
  /** Mostra a chamada desta conversa no painel. */
  onVoice?(): void;
  /** Saiu do grupo, removeu ou bloqueou: a conversa fecha. */
  onGone?(): void;
};

type Drop = "remove" | "block" | "leave";

/** Nome da conversa: o do grupo ou o do amigo. */
export function convTitle(conv: Conv, me: string, names: Record<string, string>, unknown: string): string {
  if (conv.kind === "group") return conv.name;
  const peer = conv.members.find((m) => m !== me);
  return names[peer ?? ""] ?? unknown;
}

/** Painel da direita: cabeçalho, mensagens, "escrevendo" e a caixa de texto. */
export function Conversation({ conv, me, friends, presence, names, onVoice, onGone }: Props) {
  const t = useT();
  const fail = useErrorToast();
  const typers = useTypers(conv.id).map((nodeId) => ({ nodeId, name: names[nodeId] ?? t("social.unknown") }));
  const [inviting, setInviting] = useState(false);
  const [shareMenu, setShareMenu] = useState(false);
  const shareRef = useRef<HTMLButtonElement>(null);
  const status = useSocialStatus().data;
  const maxGroup = status?.maxGroup ?? 8;
  const [membersOpen, setMembersOpen] = useState(false);
  const [ipOpen, setIpOpen] = useState(false);
  const [ipText, setIpText] = useState("");
  const [ipSaving, setIpSaving] = useState(false);
  const [ipErr, setIpErr] = useState("");
  const inVoice = useVoiceCall()?.conv === conv.id;
  const peer = conv.kind === "direct" ? conv.members.find((m) => m !== me) : undefined;
  const friend = peer ? friends.find((f) => f.nodeId === peer) : undefined;
  const title = conv.kind === "group" ? conv.name : (friend?.name ?? names[peer ?? ""] ?? t("social.unknown"));
  const online = conv.members.filter((m) => m !== me && presence[m]?.online).length;
  const p = peer ? presence[peer] : undefined;
  const via = p?.online ? viaLabel(p.via, t) : null;
  const art = useGameArt();
  const now = Date.now() / 1000;

  useEffect(() => {
    if (!ipOpen || !peer) return;
    setIpErr("");
    void socialPeerAddrs(peer)
      .then((list) => setIpText(list.join("\n")))
      .catch((e) => setIpErr(errorText(e)));
  }, [ipOpen, peer]);

  // O jogo do cabeçalho: o do amigo ou o que mais gente do grupo está jogando.
  const top =
    conv.kind === "group"
      ? topGame(conv.members.filter((m) => m !== me && presence[m]?.online).map((m) => presence[m]?.game))
      : p?.online && p.game
        ? { game: p.game, n: 1 }
        : null;
  const groupSub = t("social.conv.groupSub", { n: conv.members.length, on: online + 1 });
  let sub: ReactNode;
  if (conv.kind === "group") {
    sub = top ? (
      <>
        {groupSub} · <span className="g">{t("social.conv.groupPlaying", { n: top.n, game: top.game })}</span>
      </>
    ) : (
      groupSub
    );
  } else if (top) {
    const time = playedFor(p?.since, now);
    sub = (
      <>
        <span className="g">{t("social.list.playing", { game: top.game })}</span>
        {time && ` · ${time}`}
        {via && ` · ${t("social.via.short", { via })}`}
      </>
    );
  } else {
    sub = p?.online
      ? `${statusText(p, t("social.list.online"), t)}${via ? ` · ${t("social.via.short", { via })}` : ""}`
      : t("social.list.offline");
  }
  const others = conv.members.filter((m) => m !== me);
  const photo = (id: string) => photoOf(friends.find((f) => f.nodeId === id)?.avatar);

  const [menu, setMenu] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const [confirm, confirmDialog] = useConfirm();
  // Remover e bloquear valem para quem é amigo; sair, para grupo.
  const drops: Drop[] = conv.kind === "group" ? ["leave"] : friend?.state === "friend" ? ["remove", "block"] : [];
  const drop = async (d: Drop) => {
    setMenu(false);
    const ok = await confirm({
      title: t(`social.drop.${d}.title`, { name: title }),
      message: t(`social.drop.${d}.body`, { name: title }),
      confirmLabel: t(`social.drop.${d}`),
    });
    if (!ok) return moreRef.current?.focus();
    try {
      if (d === "leave") await socialLeaveGroup(conv.id);
      else if (peer) await (d === "block" ? socialBlock : socialRemove)(peer);
      onGone?.();
    } catch (e) {
      fail(e);
    }
  };

  const invite = (mode: ShareAccess) => {
    setShareMenu(false);
    setInviting(true);
    socialInvitePrisma(conv.id, mode)
      .catch(fail)
      .finally(() => setInviting(false));
  };

  const saveIps = async () => {
    if (!peer) return;
    setIpErr("");
    setIpSaving(true);
    const addrs = ipText
      .split(/[\n\r,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await socialSetPeerAddrs(peer, addrs);
      setIpOpen(false);
    } catch (e) {
      setIpErr(errorText(e));
    } finally {
      setIpSaving(false);
    }
  };

  const icon = { remove: <UserMinusIcon />, block: <BlockIcon />, leave: <DoorIcon /> };

  return (
    <div className="pane">
      <header className={`a-head${top ? " has-art" : ""}`} data-in>
        {top && <GameArt key={top.game} game={top.game} url={art(top.game)} className="bgart" />}
        {peer ? (
          <Avatar decorative id={peer} name={title} photo={photo(peer)} size={48} presence={dotOf(p)} />
        ) : (
          <span className="stack" aria-hidden>
            {others.slice(0, 3).map((m) => (
              <Avatar decorative key={m} id={m} name={names[m] ?? "?"} photo={photo(m)} size={40} />
            ))}
          </span>
        )}
        <div className="tt">
          <h2>{title}</h2>
          <span className="sub">{sub}</span>
        </div>
        <div className="acts">
          {onVoice && (
            <Button
              size="sm"
              variant={inVoice ? "outline" : "solid"}
              onClick={() => {
                if (!inVoice) void joinVoice(conv.id).catch(fail);
                onVoice();
              }}
            >
              <HeadIcon />
              {t(inVoice ? "social.voice.show" : "social.voice.join")}
            </Button>
          )}
          {conv.kind === "group" && (
            <Button size="sm" variant="outline" onClick={() => setMembersOpen(true)}>
              <UsersIcon />
              {t("social.conv.membersBtn", { n: conv.members.length })}
            </Button>
          )}
          <Button
            ref={shareRef}
            size="sm"
            variant="outline"
            onClick={() => setShareMenu((v) => !v)}
            disabled={inviting}
            aria-haspopup="menu"
            aria-expanded={shareMenu}
          >
            <PadIcon />
            {t("social.conv.invite")}
          </Button>
          <Popover open={shareMenu} onClose={() => setShareMenu(false)} anchorRef={shareRef} placement="bottom-end">
            <div className="cmenu" role="menu" aria-label={t("social.conv.invite")}>
              <button type="button" role="menuitem" className="cmenu-item" onClick={() => invite("watch")}>
                <PadIcon />
                {t("social.share.watchMode")}
              </button>
              <button type="button" role="menuitem" className="cmenu-item" onClick={() => invite("play")}>
                <PadIcon />
                {t("social.share.playMode")}
              </button>
            </div>
          </Popover>
          {(drops.length > 0 || !!peer) && (
            <>
              <Button
                ref={moreRef}
                size="sm"
                variant="icon"
                className="btn-ghost"
                aria-label={t("social.conv.more")}
                title={t("social.conv.more")}
                aria-haspopup="menu"
                aria-expanded={menu}
                onClick={() => setMenu((v) => !v)}
              >
                <MoreIcon />
              </Button>
              <Popover open={menu} onClose={() => setMenu(false)} anchorRef={moreRef} placement="bottom-end">
                <div className="cmenu" role="menu" aria-label={t("social.conv.more")}>
                  {peer && (
                    <button
                      type="button"
                      role="menuitem"
                      className="cmenu-item"
                      onClick={() => {
                        setMenu(false);
                        setIpOpen(true);
                      }}
                    >
                      <LinkIcon />
                      {t("social.conv.peerAddrs")}
                    </button>
                  )}
                  {drops.map((d) => (
                    <button key={d} type="button" role="menuitem" className="cmenu-item dg" onClick={() => void drop(d)}>
                      {icon[d]}
                      {t(`social.drop.${d}`)}
                    </button>
                  ))}
                </div>
              </Popover>
            </>
          )}
        </div>
      </header>
      {confirmDialog}
      <MessageList conv={conv.id} me={me} names={names} group={conv.kind === "group"} />
      <Typing typers={typers} />
      <Composer conv={conv.id} placeholder={t("social.composer.to", { name: title })} />
      <AnimatePresence>
        {membersOpen && conv.kind === "group" && (
          <DialogFrame
            key="members"
            title={t("social.group.membersTitle", { name: conv.name })}
            onClose={() => setMembersOpen(false)}
            className="soc-dlg"
          >
            <GroupMembers conv={conv} me={me} friends={friends} names={names} presence={presence} maxGroup={maxGroup} />
          </DialogFrame>
        )}
        {ipOpen && peer && (
          <DialogFrame
            key="peer-ip"
            title={t("social.conv.peerAddrsTitle", { name: title })}
            onClose={() => setIpOpen(false)}
            className="soc-dlg"
          >
            <form
              className="peer-ip"
              onSubmit={(e) => {
                e.preventDefault();
                void saveIps();
              }}
            >
              <p>{t("social.conv.peerAddrsLead")}</p>
              {!!status?.localAddrs?.length && (
                <p className="hint mono">{t("social.add.myAddrs", { addrs: status.localAddrs.slice(0, 3).join(", ") })}</p>
              )}
              <textarea
                data-autofocus
                className="field peer-ip-in"
                rows={4}
                spellCheck={false}
                placeholder={"10.254.0.12:51234\n192.168.1.40:51234"}
                aria-label={t("social.conv.peerAddrs")}
                value={ipText}
                onChange={(e) => setIpText(e.target.value)}
              />
              {ipErr && (
                <p className="err-line" role="alert">
                  {ipErr}
                </p>
              )}
              <div className="soc-foot">
                <Button variant="outline" onClick={() => setIpOpen(false)}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" variant="solid" disabled={ipSaving}>
                  {t("common.save")}
                </Button>
              </div>
            </form>
          </DialogFrame>
        )}
      </AnimatePresence>
    </div>
  );
}
