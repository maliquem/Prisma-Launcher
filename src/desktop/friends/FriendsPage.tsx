import { useEffect, useState, type CSSProperties } from "react";
import { useT } from "../../data/i18n";
import { setOpenConversation } from "../../data/social/events";
import { clearOpenRequest, useOpenRequest } from "../../data/social/notices";
import {
  useConversations,
  useFriends,
  usePresence,
  useSocialSettings,
  useSocialStatus,
} from "../../data/social/queries";
import { AddFriend } from "../../social/AddFriend";
import { Conversation, convTitle } from "../../social/Conversation";
import { FirstRun } from "../../social/FirstRun";
import { FriendList } from "../../social/FriendList";
import { NewGroup } from "../../social/NewGroup";
import { ProfileEditor } from "../../social/ProfileEditor";
import { Requests } from "../../social/Requests";
import { VoiceDock } from "../../social/voice/VoiceDock";
import { VoicePane } from "../../social/voice/VoicePane";
import LoadError from "../../ui/LoadError";
import ResizeHandle, { useResizableWidth } from "../../ui/ResizeHandle";
import ViewSwap from "../../ui/ViewSwap";
import "../../social/social.css";

type Right =
  | { kind: "conv"; id: string }
  | { kind: "voice"; id: string }
  | { kind: "add"; link?: string }
  | { kind: "group" }
  | { kind: "profile" }
  | { kind: "none" };

/** Amigos: a lista à esquerda e a conversa (ou adicionar amigo, ou novo grupo) à direita. */
export default function FriendsPage({ onOpenConv }: { onOpenConv?: (conv: string | null) => void } = {}) {
  const t = useT();
  const status = useSocialStatus();
  const on = status.data?.enabled ?? false;
  const friends = useFriends(on);
  const presence = usePresence(on);
  const convs = useConversations(on);
  const mine = useSocialSettings(on).data;
  const [right, setRight] = useState<Right>({ kind: "none" });
  const side = useResizableWidth({ key: "ui.friends_side_width", def: 300, min: 240, max: 480 });

  const openReq = useOpenRequest();
  useEffect(() => {
    if (!openReq) return;
    if (openReq.target?.kind === "conv") setRight({ kind: "conv", id: openReq.target.conv });
    if (openReq.target?.kind === "add") setRight({ kind: "add", link: openReq.target.link });
    clearOpenRequest();
  }, [openReq]);

  const openId = right.kind === "conv" || right.kind === "voice" ? right.id : null;
  useEffect(() => {
    setOpenConversation(openId);
    onOpenConv?.(openId);
    return () => setOpenConversation(null);
  }, [openId, onOpenConv]);

  if (!status.data) {
    return status.isError ? (
      <div className="social-page social-first">
        <LoadError error={status.error} onRetry={() => void status.refetch()} />
      </div>
    ) : null;
  }
  if (!on || !status.data.nodeId) {
    return (
      <div className="social-page social-first">
        <FirstRun />
      </div>
    );
  }

  const me = {
    nodeId: status.data.nodeId,
    name: status.data.name,
    status: mine?.status,
    note: mine?.note,
    avatar: mine?.avatar,
  };
  const list = friends.data ?? [];
  const pres = presence.data ?? {};
  const cs = convs.data ?? [];
  const names: Record<string, string> = {
    ...Object.fromEntries(list.map((f) => [f.nodeId, f.name])),
    [me.nodeId]: me.name,
  };
  const conv = openId ? cs.find((c) => c.id === openId) : undefined;

  let body;
  let view: string = right.kind;
  if (right.kind === "add") body = <AddFriend key={right.link} initial={right.link} />;
  else if (right.kind === "profile") body = <ProfileEditor />;
  else if (right.kind === "group")
    body = <NewGroup friends={list} onCreated={(id) => setRight({ kind: "conv", id })} />;
  else if (conv && right.kind === "voice") {
    body = (
      <VoicePane
        conv={conv.id}
        title={convTitle(conv, me.nodeId, names, t("social.unknown"))}
        names={names}
        onChat={() => setRight({ kind: "conv", id: conv.id })}
      />
    );
    view = `voice-${conv.id}`;
  } else if (conv) {
    body = (
      <Conversation
        conv={conv}
        me={me.nodeId}
        friends={list}
        presence={pres}
        names={names}
        onVoice={() => setRight({ kind: "voice", id: conv.id })}
        onGone={() => setRight({ kind: "none" })}
      />
    );
    view = conv.id;
  } else if (friends.isError) {
    body = <LoadError error={friends.error} onRetry={() => void friends.refetch()} />;
  } else {
    body = (
      <div className="empty">
        <b>{t("social.page.emptyTitle")}</b>
        <span>{t(list.some((f) => f.state === "friend") ? "social.page.pick" : "social.page.noFriends")}</span>
      </div>
    );
  }

  return (
    <div className="social-page" style={{ "--side-w": `${side.width}px` } as CSSProperties}>
      <div className="side-col">
        <Requests friends={list} />
        <FriendList
          me={me}
          friends={list}
          presence={pres}
          convs={cs}
          selected={openId}
          onOpen={(id) => setRight({ kind: "conv", id })}
          onAdd={() => setRight({ kind: "add" })}
          onNewGroup={() => setRight({ kind: "group" })}
          onProfile={() => setRight({ kind: "profile" })}
        />
        <VoiceDock
          title={(id) => {
            const c = cs.find((x) => x.id === id);
            return c ? convTitle(c, me.nodeId, names, t("social.unknown")) : t("social.unknown");
          }}
          onOpen={(id) => setRight({ kind: "voice", id })}
        />
      </div>
      <ResizeHandle size={side} label={t("list.resize")} />
      <section className="panes">
        <ViewSwap view={view}>{body}</ViewSwap>
      </section>
    </div>
  );
}
