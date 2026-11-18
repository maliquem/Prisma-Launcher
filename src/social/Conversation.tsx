import { useState } from "react";
import { useT } from "../data/i18n";
import { socialInvitePrisma } from "../data/social/api";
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

type Props = {
  conv: Conv;
  me: string;
  friends: Friend[];
  presence: Record<string, PresenceView>;
  names: Record<string, string>;
  /** Mostra a chamada desta conversa no painel. */
  onVoice?(): void;
};

/** Nome da conversa: o do grupo ou o do amigo. */
export function convTitle(conv: Conv, me: string, names: Record<string, string>, unknown: string): string {
  if (conv.kind === "group") return conv.name;
  const peer = conv.members.find((m) => m !== me);
  return names[peer ?? ""] ?? unknown;
}

/** Painel da direita: cabeçalho, mensagens, "escrevendo" e a caixa de texto. */
export function Conversation({ conv, me, friends, presence, names, onVoice }: Props) {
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
      </header>
      <MessageList conv={conv.id} me={me} names={names} />
      <Typing typers={typers} />
      <Composer conv={conv.id} placeholder={t("social.composer.to", { name: title })} />
    </div>
  );
}
