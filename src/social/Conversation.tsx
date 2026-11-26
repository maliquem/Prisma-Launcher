import { useRef, useState, type ReactNode } from "react";
import { useT } from "../data/i18n";
import { socialBlock, socialInvitePrisma, socialLeaveGroup, socialRemove } from "../data/social/api";
import { useTypers } from "../data/social/events";
import type { Conversation as Conv, Friend, PresenceView } from "../data/social/types";
import { Avatar } from "./Avatar";
import { dotOf, photoOf, playedFor, statusText } from "./presence";
import { GameArt, topGame, useGameArt } from "./GameArt";
import Button from "../ui/Button";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { Typing } from "./Typing";
import { joinVoice, useVoiceCall } from "../data/social/voice";
import { BlockIcon, DoorIcon, HeadIcon, PadIcon, UserMinusIcon } from "./icons";
import { useErrorToast } from "../ui/Toast";
import Popover from "../ui/Popover";
import { MoreIcon } from "../ui/icons";
import { useConfirm } from "../desktop/edit/ConfirmDialog";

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
  const inVoice = useVoiceCall()?.conv === conv.id;
  const peer = conv.kind === "direct" ? conv.members.find((m) => m !== me) : undefined;
  const friend = peer ? friends.find((f) => f.nodeId === peer) : undefined;
  const title = conv.kind === "group" ? conv.name : (friend?.name ?? names[peer ?? ""] ?? t("social.unknown"));
  const online = conv.members.filter((m) => m !== me && presence[m]?.online).length;
  const p = peer ? presence[peer] : undefined;
  const art = useGameArt();
  const now = Date.now() / 1000;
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
      </>
    );
  } else sub = p?.online ? statusText(p, t("social.list.online"), t) : t("social.list.offline");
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

  const invite = () => {
    setInviting(true);
    socialInvitePrisma(conv.id)
      .catch(fail)
      .finally(() => setInviting(false));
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
          <Button size="sm" variant="outline" onClick={invite} disabled={inviting}>
            <PadIcon />
            {t("social.conv.invite")}
          </Button>
          {drops.length > 0 && (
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
    </div>
  );
}
