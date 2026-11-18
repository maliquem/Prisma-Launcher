import { useRef, useState } from "react";
import { useT } from "../data/i18n";
import { socialBlock, socialInvitePrisma, socialLeaveGroup, socialRemove } from "../data/social/api";
import { useTypers } from "../data/social/events";
import type { Conversation as Conv, Friend, PresenceView } from "../data/social/types";
import { Avatar } from "./Avatar";
import { dotOf, photoOf, statusText } from "./presence";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { Typing } from "./Typing";
import { joinVoice, useVoiceCall } from "../data/social/voice";
import { MicIcon, PadIcon } from "./icons";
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
  const sub =
    conv.kind === "group"
      ? t("social.conv.groupSub", { n: conv.members.length, on: online })
      : p?.online
        ? statusText(p, t("social.list.online"), t)
        : t("social.list.offline");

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

  return (
    <div className="pane">
      <header className="chead">
        {peer && <Avatar id={peer} name={title} photo={photoOf(friend?.avatar)} size={40} presence={dotOf(p)} />}
        <div className="tt">
          <h2>{title}</h2>
          <small>{sub}</small>
        </div>
        <button type="button" className="pill" onClick={invite} disabled={inviting}>
          <PadIcon />
          {t("social.conv.invite")}
        </button>
        {onVoice && (
          <button
            type="button"
            className="pill"
            onClick={() => {
              if (!inVoice) void joinVoice(conv.id).catch(fail);
              onVoice();
            }}
          >
            <MicIcon />
            {t(inVoice ? "social.voice.show" : "social.voice.join")}
          </button>
        )}
        {drops.length > 0 && (
          <span className="cmore">
            <button
              ref={moreRef}
              type="button"
              className="pill icon"
              aria-label={t("social.conv.more")}
              title={t("social.conv.more")}
              aria-haspopup="menu"
              aria-expanded={menu}
              onClick={() => setMenu((v) => !v)}
            >
              <MoreIcon />
            </button>
            <Popover open={menu} onClose={() => setMenu(false)} anchorRef={moreRef} placement="bottom-end">
              <div className="cmenu" role="menu" aria-label={t("social.conv.more")}>
                {drops.map((d) => (
                  <button key={d} type="button" role="menuitem" className="cmenu-item" onClick={() => void drop(d)}>
                    {t(`social.drop.${d}`)}
                  </button>
                ))}
              </div>
            </Popover>
          </span>
        )}
      </header>
      {confirmDialog}
      <MessageList conv={conv.id} me={me} names={names} />
      <Typing typers={typers} />
      <Composer conv={conv.id} placeholder={t("social.composer.to", { name: title })} />
    </div>
  );
}
