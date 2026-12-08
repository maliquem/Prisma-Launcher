import { AnimatePresence } from "motion/react";
import { useEffect, useState, type CSSProperties } from "react";
import { useT } from "../../data/i18n";
import { activeTransfersOf, hasFilesCap, usePrismaFiles } from "../../data/prismaFiles";
import { usePrisma } from "../../data/queries";
import { socialReconnect } from "../../data/social/api";
import { setNetOnline, setOpenConversation, useNetOnline } from "../../data/social/events";
import { clearOpenRequest, useOpenRequest } from "../../data/social/notices";
import {
  useConversations,
  useFriends,
  usePresence,
  useSocialSettings,
  useSocialStatus,
} from "../../data/social/queries";
import { AddFriend, CodeCard, PasteBox } from "../../social/AddFriend";
import { Conversation, convTitle } from "../../social/Conversation";
import { FirstRun } from "../../social/FirstRun";
import { FriendContextMenu, type FriendMenuTarget } from "../../social/FriendContextMenu";
import { FriendList } from "../../social/FriendList";
import { AlertIcon, ArrowLeftIcon } from "../../social/icons";
import { NewGroup } from "../../social/NewGroup";
import { PrismaFilesPanel } from "../../social/PrismaFilesPanel";
import { ProfileEditor } from "../../social/ProfileEditor";
import { Requests } from "../../social/Requests";
import { VoiceDock } from "../../social/voice/VoiceDock";
import { VoicePane } from "../../social/voice/VoicePane";
import Button from "../../ui/Button";
import LoadError from "../../ui/LoadError";
import ResizeHandle, { useResizableWidth } from "../../ui/ResizeHandle";
import Skeleton from "../../ui/Skeleton";
import ViewSwap from "../../ui/ViewSwap";
import DialogFrame from "../edit/DialogFrame";
import "../../social/social.css";

type Right =
  | { kind: "conv"; id: string }
  | { kind: "voice"; id: string }
  | { kind: "files" }
  | { kind: "none" };
type Dialog = { kind: "add"; link?: string } | { kind: "group" } | { kind: "profile" } | { kind: "req" } | null;

/** Quanto dura a entrada escalonada da página (as linhas e o cabeçalho sobem uma a uma). */
const ENTER_MS = 1400;

/** Bolhas de carregamento da conversa, alternando os lados. */
function SkeletonMain() {
  const w = ["42%", "55%", "30%", "35%", "24%"];
  return (
    <div className="sk-main" aria-hidden>
      <Skeleton height={56} width="50%" />
      {w.map((x, i) => (
        <Skeleton key={i} className={i % 2 ? "b r" : "b"} width={x} />
      ))}
    </div>
  );
}

/** Sem ninguém na lista: o par de círculos, o texto e o meu código já na tela. */
function EmptyHero() {
  const t = useT();
  return (
    <div className="hero-empty" data-in>
      <svg className="pair" viewBox="0 0 200 72" aria-hidden>
        <circle cx="36" cy="36" r="22" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="164" cy="36" r="22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 5" />
        <line className="ln" x1="62" y1="36" x2="138" y2="36" stroke="currentColor" strokeWidth="1.5" />
      </svg>
      <h2>{t("social.page.emptyHero")}</h2>
      <p>{t("social.add.lead")}</p>
      <CodeCard />
      <PasteBox solid />
    </div>
  );
}

/** Amigos (Vitrine): a lista à esquerda, a conversa ou a voz à direita; o resto abre em diálogo. */
export default function FriendsPage({
  onOpenConv,
  inOverlay = false,
}: {
  onOpenConv?: (conv: string | null) => void;
  inOverlay?: boolean;
} = {}) {
  const t = useT();
  const status = useSocialStatus();
  const on = status.data?.enabled ?? false;
  const prisma = usePrisma().data;
  const hasFiles = !!prisma?.connected && hasFilesCap(prisma.caps);
  const files = usePrismaFiles(hasFiles);
  const friends = useFriends(on);
  const presence = usePresence(on);
  const convs = useConversations(on);
  const mine = useSocialSettings(on).data;
  const [right, setRight] = useState<Right>({ kind: "none" });
  const [dialog, setDialog] = useState<Dialog>(null);
  const [ctxMenu, setCtxMenu] = useState<FriendMenuTarget | null>(null);
  const [entering, setEntering] = useState(true);
  const side = useResizableWidth({ key: "ui.friends_side_width", def: 300, min: 240, max: 480 });
  const netOnline = useNetOnline();
  const [retrying, setRetrying] = useState(false);

  // Conta a entrada só quando a lista chega, para a escada aparecer nas linhas de verdade, não no esqueleto.
  const ready = !!status.data && !friends.isPending;
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => setEntering(false), ENTER_MS);
    return () => clearTimeout(id);
  }, [ready]);

  const openReq = useOpenRequest();
  useEffect(() => {
    if (!openReq) return;
    if (openReq.target?.kind === "conv") setRight({ kind: "conv", id: openReq.target.conv });
    if (openReq.target?.kind === "add") setDialog({ kind: "add", link: openReq.target.link });
    if (openReq.target?.kind === "files") setRight({ kind: "files" });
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
    if (right.kind === "files") {
      return (
        <div className="social-page social-single">
          {hasFiles ? (
            <PrismaFilesPanel inOverlay={inOverlay} onBack={() => setRight({ kind: "none" })} />
          ) : (
            <div className="pf-unavail">
              <Button size="sm" variant="ghost" onClick={() => setRight({ kind: "none" })}>
                <ArrowLeftIcon />
                {t("common.back")}
              </Button>
              <p className="a-pick">{t("prisma.files.unavailable")}</p>
            </div>
          )}
        </div>
      );
    }
    return (
      <div className="social-page social-first">
        <div className="pf-first-wrap">
          <FirstRun />
          {hasFiles && (
            <Button size="sm" variant="outline" onClick={() => setRight({ kind: "files" })}>
              {t("prisma.files.openPanel")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  const me = {
    enabled: status.data.enabled,
    nodeId: status.data.nodeId,
    name: status.data.name,
    status: mine?.status,
    note: mine?.note,
    avatar: mine?.avatar,
    myGame: status.data.myGame,
  };
  const list = friends.data ?? [];
  const pres = presence.data ?? {};
  const cs = convs.data ?? [];
  const names: Record<string, string> = {
    ...Object.fromEntries(list.map((f) => [f.nodeId, f.name])),
    [me.nodeId]: me.name,
  };
  const conv = openId ? cs.find((c) => c.id === openId) : undefined;
  const loading = friends.isPending;
  const nobody = !list.some((f) => f.state === "friend") && !cs.some((c) => c.kind === "group");
  const close = () => setDialog(null);

  let body;
  let view: string = right.kind;

  if (right.kind === "files") {
    body = hasFiles ? (
      <PrismaFilesPanel inOverlay={inOverlay} />
    ) : (
      <p className="a-pick">{t("prisma.files.unavailable")}</p>
    );
    view = "files";
  } else if (conv && right.kind === "voice") {
    body = (
      <VoicePane
        conv={conv.id}
        title={convTitle(conv, me.nodeId, names, t("social.unknown"))}
        names={names}
        presence={pres}
        myGame={me.myGame}
        onChat={() => setRight({ kind: "conv", id: conv.id })}
        onFiles={hasFiles ? () => setRight({ kind: "files" }) : undefined}
        onPeerContextMenu={(nodeId, name, e) => setCtxMenu({ nodeId, name, x: e.clientX, y: e.clientY })}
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
  } else if (loading) {
    body = <SkeletonMain />;
    view = "loading";
  } else if (nobody) {
    body = <EmptyHero />;
    view = "empty";
  } else {
    body = <p className="a-pick">{t("social.page.pick")}</p>;
  }

  const retryNet = async () => {
    setRetrying(true);
    try {
      const ok = await socialReconnect();
      setNetOnline(ok);
      void status.refetch();
    } catch {
      /* mantém aviso offline */
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div
      className={`social-page a${entering ? " entering" : ""}`}
      style={{ "--side-w": `${side.width}px` } as CSSProperties}
    >
      {me.enabled && !netOnline && (
        <div className="net" role="status">
          <AlertIcon />
          <span>{t("social.net.offline")}</span>
          <Button size="sm" variant="ghost" disabled={retrying} onClick={() => void retryNet()}>
            {retrying ? t("social.net.retrying") : t("social.net.retry")}
          </Button>
        </div>
      )}
      <div className="a-side side-col">
        <FriendList
          me={me}
          friends={list}
          presence={pres}
          convs={cs}
          selected={openId}
          loading={loading}
          onOpen={(id) => setRight({ kind: "conv", id })}
          onAdd={() => setDialog({ kind: "add" })}
          onNewGroup={() => setDialog({ kind: "group" })}
          onProfile={() => setDialog({ kind: "profile" })}
          onRequests={() => setDialog({ kind: "req" })}
          onFriendContextMenu={(f, e) => setCtxMenu({ nodeId: f.nodeId, name: f.name, x: e.clientX, y: e.clientY })}
          files={
            hasFiles
              ? {
                  active: !!files.data?.active,
                  activeCount: activeTransfersOf(files.data).length,
                  selected: right.kind === "files",
                  onOpen: () => setRight({ kind: "files" }),
                }
              : undefined
          }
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
      <section className="a-main panes">
        <ViewSwap view={view}>{body}</ViewSwap>
      </section>
      <AnimatePresence>
        {dialog?.kind === "add" && (
          <DialogFrame key="add" title={t("social.add.title")} onClose={close} wide className="soc-dlg">
            <AddFriend key={dialog.link} initial={dialog.link} />
          </DialogFrame>
        )}
        {dialog?.kind === "group" && (
          <DialogFrame key="group" title={t("social.group.new")} onClose={close} className="soc-dlg">
            <NewGroup
              friends={list}
              presence={pres}
              onCancel={close}
              onCreated={(id) => {
                close();
                setRight({ kind: "conv", id });
              }}
            />
          </DialogFrame>
        )}
        {dialog?.kind === "profile" && (
          <DialogFrame key="profile" title={t("social.profile.title")} onClose={close} className="soc-dlg">
            <ProfileEditor onDone={close} />
          </DialogFrame>
        )}
        {dialog?.kind === "req" && (
          <DialogFrame key="req" title={t("social.req.title")} onClose={close} className="soc-dlg">
            <Requests friends={list} />
          </DialogFrame>
        )}
      </AnimatePresence>
      <FriendContextMenu
        target={ctxMenu}
        me={me.nodeId}
        friends={list}
        convs={cs}
        presence={pres}
        onClose={() => setCtxMenu(null)}
        onOpenConv={(id) => setRight({ kind: "conv", id })}
        onOpenVoice={(id) => setRight({ kind: "voice", id })}
      />
    </div>
  );
}
