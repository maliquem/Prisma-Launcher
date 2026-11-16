import { useState } from "react";
import { useT } from "../data/i18n";
import { socialInvitePrisma } from "../data/social/api";
import { useTypers } from "../data/social/events";
import type { Conversation as Conv, Friend, PresenceView } from "../data/social/types";
import { Avatar } from "./Avatar";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { Typing } from "./Typing";
import { PadIcon } from "./icons";

type Props = {
  conv: Conv;
  me: string;
  friends: Friend[];
  presence: Record<string, PresenceView>;
  names: Record<string, string>;
};

/** Painel da direita: cabeçalho, mensagens, "escrevendo" e a caixa de texto. */
export function Conversation({ conv, me, friends, presence, names }: Props) {
  const t = useT();
  const typers = useTypers(conv.id).map((nodeId) => ({ nodeId, name: names[nodeId] ?? t("social.unknown") }));
  const [inviting, setInviting] = useState(false);
  const peer = conv.kind === "direct" ? conv.members.find((m) => m !== me) : undefined;
  const friend = peer ? friends.find((f) => f.nodeId === peer) : undefined;
  const title = conv.kind === "group" ? conv.name : (friend?.name ?? names[peer ?? ""] ?? t("social.unknown"));
  const online = conv.members.filter((m) => m !== me && presence[m]?.online).length;
  const p = peer ? presence[peer] : undefined;
  const sub =
    conv.kind === "group"
      ? t("social.conv.groupSub", { n: conv.members.length, on: online })
      : p?.game
        ? t("social.list.playing", { game: p.game })
        : p?.online
          ? t("social.list.online")
          : t("social.list.offline");

  const invite = () => {
    setInviting(true);
    socialInvitePrisma(conv.id)
      .catch(() => {})
      .finally(() => setInviting(false));
  };

  return (
    <div className="pane">
      <header className="chead">
        {peer && <Avatar id={peer} name={title} size={40} presence={p?.game ? "game" : p?.online ? "on" : "off"} />}
        <div className="tt">
          <h2>{title}</h2>
          <small>{sub}</small>
        </div>
        <button type="button" className="pill" onClick={invite} disabled={inviting}>
          <PadIcon />
          {t("social.conv.invite")}
        </button>
      </header>
      <MessageList conv={conv.id} me={me} names={names} />
      <Typing typers={typers} />
      <Composer conv={conv.id} placeholder={t("social.composer.to", { name: title })} />
    </div>
  );
}
