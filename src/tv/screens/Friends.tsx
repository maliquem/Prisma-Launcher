import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import * as appApi from "../../data/api";
import { errorText } from "../../data/errors";
import { formatBytes, formatSpeed } from "../../data/format";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import {
  activeTransfersOf,
  hasFilesCap,
  isActiveTransfer,
  localPeerOf,
  onlinePeersCount,
  routeLabel,
  transferPercent,
  usePrismaFiles,
  usePrismaFilesActions,
} from "../../data/prismaFiles";
import { hasCap } from "../../data/prismaOptions";
import { usePrisma } from "../../data/queries";
import {
  socialAdd,
  socialAnswer,
  socialAnswerGroup,
  socialEnable,
  socialInvitePrisma,
  socialSend,
} from "../../data/social/api";
import { dropGroupInvite, setOpenConversation, useGroupInvites, useTypers, useUnread } from "../../data/social/events";
import {
  useConversations,
  useFriends,
  usePresence,
  useSocialSave,
  useSocialSettings,
  useSocialStatus,
} from "../../data/social/queries";
import type { ShareAccess, Status } from "../../data/social/types";
import { AddFriend } from "../../social/AddFriend";
import { Avatar, type PresenceDot } from "../../social/Avatar";
import { GameArt, useGameArt } from "../../social/GameArt";
import { Eq, FilesIcon, UserPlusIcon } from "../../social/icons";
import { directWith, groupFriends } from "../../social/FriendList";
import { MessageList } from "../../social/MessageList";
import { dotOf, myDot, photoOf, statusText, viaLabel } from "../../social/presence";
import { NAME_MAX, NOTE_MAX, STATUSES } from "../../social/ProfileEditor";
import { Typing } from "../../social/Typing";
import { VoiceTile } from "../../social/voice/VoiceTile";
import { toggleVoice, useVoiceCall } from "../../data/social/voice";
import "../../social/social.css";
import { useFocus } from "../focus/Focus";
import type { Action } from "../input/pad";
import { useLayer } from "../overlays/layer";
import { tvSound } from "../sounds";
import { Glyph } from "../ui/Glyph";
import { HintBar } from "../ui/HintBar";
import { Keyboard, KeyboardHints } from "../ui/Keyboard";
import { Press } from "../ui/Press";

/** Respostas de um toque, na ordem do mockup. */
export const QUICK = ["go", "in", "five", "gg", "brb"] as const;

/** Teclado por cima da tela: B fecha sem fazer nada, OK entrega o texto. */
function KbLayer({
  label,
  initial = "",
  onDone,
  onClose,
}: {
  label: string;
  initial?: string;
  onDone(v: string): void;
  onClose(): void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState(initial);
  useLayer(ref, onClose);
  return (
    <div ref={ref} className="tv-ov tv-search">
      <div className="tv-bgx" />
      <div className="tv-swrap">
        <div className="tv-lbl">{label}</div>
        <div className="tv-field">
          {v}
          <i />
        </div>
        <Keyboard value={v} onChange={setV} onDone={(x) => onDone(x)} />
      </div>
      <KeyboardHints back={t("common.cancel")} />
    </div>
  );
}

type Sec = "playing" | "groups" | "online" | "offline";
type Item = {
  id: string;
  name: string;
  av: string;
  photo: string | null;
  dot?: PresenceDot;
  sub: string;
  off: boolean;
  game: string | null;
  sec: Sec;
};
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ") || undefined;

/** Amigos na tela cheia (a aba Amigos): lista à esquerda, conversa ou perfil à direita, Y escreve, LB/RB troca de aba. */
export function Friends({
  onBack,
  initialConv,
  initialLink,
  onSection,
}: {
  onBack(): void;
  initialConv?: string | null;
  initialLink?: string;
  /** LB/RB: a aba ao lado. */
  onSection?(d: 1 | -1): void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const focus = useFocus();
  const status = useSocialStatus();
  const on = status.data?.enabled ?? false;
  const me = status.data?.nodeId ?? "";
  const friends = useFriends(on).data ?? [];
  const pres = usePresence(on).data ?? {};
  const convs = useConversations(on).data ?? [];
  const unread = useUnread();
  const invites = useGroupInvites();
  const root = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<string | null>(initialConv ?? null);
  const [mode, setMode] = useState<"conv" | "add" | "profile" | "files">(
    initialLink ? "add" : initialConv === "files" ? "files" : "conv",
  );
  const adding = mode === "add";
  const profile = mode === "profile";
  const showFiles = mode === "files";
  const prisma = usePrisma().data;
  const hasFiles = !!prisma?.connected && hasFilesCap(prisma.caps);
  const canShareInvite = !!prisma?.connected && hasCap(prisma.caps, "share_invite");
  const filesQuery = usePrismaFiles(hasFiles);
  const fileActions = usePrismaFilesActions();
  const [filesBusy, setFilesBusy] = useState(false);
  const [filesDest, setFilesDest] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  // O teclado escreve na conversa ("text") ou num campo do perfil.
  const [kb, setKb] = useState<"text" | "name" | "note" | null>(null);
  const mine = useSocialSettings(on).data;
  const save = useSocialSave();
  const [err, setErr] = useState("");
  const call = useVoiceCall();
  const art = useGameArt();

  const names: Record<string, string> = { [me]: status.data?.name ?? "" };
  for (const f of friends) names[f.nodeId] = f.name;

  const items = useMemo<Item[]>(() => {
    const { playing, online, offline } = groupFriends(friends, pres);
    const groups = convs
      .filter((c) => c.kind === "group")
      .map((c) => ({
        id: c.id,
        name: c.name,
        av: c.id,
        photo: null,
        sub: t("social.conv.groupSub", {
          n: c.members.length,
          on: c.members.filter((m) => m !== me && pres[m]?.online).length + 1, // eu também estou online
        }),
        off: false,
        game: null,
        sec: "groups" as Sec,
      }));
    const people = [...playing, ...online, ...offline].flatMap((f) => {
      const c = directWith(convs, f.nodeId);
      if (!c) return [];
      const p = pres[f.nodeId];
      const via = p?.online ? viaLabel(p.via, t) : null;
      const baseSub = p?.online ? statusText(p, t("social.list.online"), t) : t("social.list.offline");
      const sub = via ? `${baseSub} · ${t("social.via.short", { via })}` : baseSub;
      const sec: Sec = !p?.online ? "offline" : p.game ? "playing" : "online";
      return [
        { id: c.id, name: f.name, av: f.nodeId, photo: photoOf(f.avatar), dot: dotOf(p), sub, off: !p?.online, game: p?.game ?? null, sec },
      ];
    });
    const all: Item[] = [...groups, ...people];
    return (["playing", "groups", "online", "offline"] as Sec[]).flatMap((k) => all.filter((i) => i.sec === k));
  }, [friends, pres, convs, me, t]);

  const cur = mode !== "conv" ? null : (items.find((i) => i.id === sel) ?? items[0] ?? null);
  const curId = cur?.id ?? null;
  useEffect(() => {
    setOpenConversation(curId);
    return () => setOpenConversation(null);
  }, [curId]);

  // Primeiro foco quando a lista chega.
  const ready = status.isSuccess;
  // A conversa do aviso ganha o foco quando aparece na lista (as conversas podem chegar depois).
  const convFocused = useRef(!initialConv);
  useEffect(() => {
    if (!ready) return;
    const conv = convFocused.current
      ? null
      : root.current?.querySelector<HTMLElement>(`[data-conv="${CSS.escape(initialConv ?? "")}"]`);
    if (conv) {
      convFocused.current = true;
      focus.setFocus(conv);
    } else if (!root.current?.contains(focus.focused)) {
      focus.setFocus(root.current?.querySelector<HTMLElement>("[data-f]"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, items.length, hasFiles]);

  // A conversa segue o foco: andar na lista com o direcional já abre a conversa.
  const focusedConv = root.current?.contains(focus.focused) ? focus.focused?.dataset.conv : undefined;
  useEffect(() => {
    if (!focusedConv) return;
    if (focusedConv === "files") {
      setMode("files");
      return;
    }
    setMode("conv");
    setSel(focusedConv);
  }, [focusedConv]);

  useLayer(root, onBack, (a: Action) => {
    if (kb) return false;
    if (a === "confirm") {
      const card = focus.focused?.closest<HTMLElement>("[data-tv-card]");
      if (card) {
        if (card.dataset.inert !== undefined) {
          tvSound("error");
          return false;
        }
        const btn = card.querySelector<HTMLButtonElement>("button:not(:disabled)");
        if (!btn) return false;
        btn.click();
        return true;
      }
      return false;
    }
    if (a === "filters" && !showFiles && (!on || cur || adding)) setKb("text");
    else if ((a === "prev" || a === "next") && onSection) onSection(a === "next" ? 1 : -1);
    else if ((a === "prevGame" || a === "nextGame") && cur) {
      // LT/RT rolam o histórico: as mensagens não são focáveis.
      const box = root.current?.querySelector<HTMLElement>(".msgs");
      box?.scrollBy({ top: (a === "nextGame" ? 1 : -1) * box.clientHeight * 0.6, behavior: "smooth" });
    }
    else if (a === "details" && on && curId) {
      setErr("");
      void toggleVoice(curId).catch((e) => setErr(errorText(e)));
    }
    else return false;
    return true;
  });

  const send = (text: string) => {
    if (!curId || !text.trim()) return;
    void socialSend(curId, text.trim())
      .then(() => qc.invalidateQueries({ queryKey: keys.social.messages(curId) }))
      .catch((e) => setErr(errorText(e)));
  };
  const fail = (e: unknown) => setErr(errorText(e));
  // Aceitar/recusar na linha, com o botão do controle em uso.
  const answerHint = (
    <span className="rh">
      <span>
        <Glyph action="confirm" />
        {t("social.req.accept")}
      </span>
      <span>
        <Glyph action="details" />
        {t("social.req.decline")}
      </span>
    </span>
  );
  const setStatus = (s: Status) => {
    setErr("");
    save({ status: s }).catch(fail);
  };
  const typed = (v: string) => {
    const field = kb;
    setKb(null);
    if (field === "name" || field === "note") {
      const x = v.trim().slice(0, field === "name" ? NAME_MAX : NOTE_MAX);
      // Apelido vazio não grava; recado vazio apaga.
      if (field === "name" && !x) return;
      setErr("");
      save({ [field]: x }).catch(fail);
      return;
    }
    const x = v.trim();
    if (!x) return;
    setErr("");
    if (!on) {
      void socialEnable(x)
        .then(() => qc.invalidateQueries({ queryKey: keys.social.all }))
        .catch((e) => setErr(errorText(e)));
    } else if (adding) {
      void socialAdd(x)
        .then(() => qc.invalidateQueries({ queryKey: keys.social.friends }))
        .catch((e) => setErr(errorText(e)));
    } else send(x);
  };
  const refresh = () => qc.invalidateQueries({ queryKey: keys.social.all });

  const typers = useTypers(curId ?? "").map((id) => ({ nodeId: id, name: names[id] ?? t("social.unknown") }));
  const asks = friends.filter((f) => f.state === "requestReceived");

  const filesData = filesQuery.data;
  const filesActiveCount = filesData ? activeTransfersOf(filesData).length : 0;
  const runFiles = async (fn: () => Promise<unknown>) => {
    setFilesBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      setFilesBusy(false);
    }
  };
  const pickAddFiles = async (kind: "files" | "folders") => {
    if (filesBusy) return;
    try {
      const picked = kind === "files" ? await appApi.pickFiles() : await appApi.pickFolders();
      if (!picked.length) return;
      await runFiles(() => fileActions.add(picked));
    } catch (e) {
      fail(e);
    }
  };
  const pickFilesDest = async () => {
    if (filesBusy) return;
    try {
      const dir = await appApi.pickFolder();
      if (dir) setFilesDest(dir);
    } catch (e) {
      fail(e);
    }
  };
  const sendInvite = (mode: ShareAccess) => {
    if (!curId || inviting) return;
    setInviting(true);
    setErr("");
    void socialInvitePrisma(curId, mode)
      .catch(fail)
      .finally(() => setInviting(false));
  };

  const myStatus: Status = mine?.status ?? "online";
  const myName = mine?.name || status.data?.name || "";
  let right: React.ReactNode;
  if (showFiles) {
    if (!hasFiles) {
      right = (
        <div className="tvf-empty">
          <h2>{t("prisma.files.title")}</h2>
          <p>{t("prisma.files.unavailable")}</p>
        </div>
      );
    } else if (filesQuery.isPending) {
      right = (
        <div className="tvf-empty">
          <p>{t("prisma.files.title")}</p>
        </div>
      );
    } else if (filesQuery.isError) {
      right = (
        <div className="tvf-empty">
          <p>{errorText(filesQuery.error)}</p>
          <Press className="tv-pill" onPress={() => void filesQuery.refetch()}>
            {t("common.retry")}
          </Press>
        </div>
      );
    } else {
      const f = filesQuery.data;
      const local = localPeerOf(f);
      const remotes = f.peers.filter((p) => p.id !== "local");
      right = (
        <div className="tvf-files" data-sy data-pad="60">
          <header className="ta-head">
            <h2>{t("prisma.files.title")}</h2>
            <span className="sub">
              {t(f.active ? "prisma.files.on" : "prisma.files.off")} ·{" "}
              {t("prisma.files.onlinePeers", { count: onlinePeersCount(f) })}
            </span>
          </header>
          <div className="tvf-files-bar">
            <Press
              className={cx("tv-pill", f.active && "full")}
              onPress={() => {
                if (!filesBusy) void runFiles(() => fileActions.setActive(!f.active));
              }}
            >
              {t(f.active ? "prisma.files.turnOff" : "prisma.files.turnOn")}
            </Press>
            <Press className="tv-pill" onPress={() => void pickAddFiles("files")}>
              {t("prisma.files.addFiles")}
            </Press>
            <Press className="tv-pill" onPress={() => void pickAddFiles("folders")}>
              {t("prisma.files.addFolders")}
            </Press>
            <Press
              className="tv-pill"
              onPress={() => void appApi.prismaOpenPage("share").catch(fail)}
            >
              {t("prisma.files.openPrisma")}
            </Press>
          </div>
          <div className="tvf-files-dest">
            <span className="lbl">{t("prisma.files.dest")}</span>
            <span className={cx("tvf-files-dest-val", filesDest && "mono")} title={filesDest ?? undefined}>
              {filesDest ?? t("prisma.files.destDefault")}
            </span>
            <Press className="tv-pill" onPress={() => void pickFilesDest()}>
              {t("prisma.files.destPick")}
            </Press>
            {filesDest && (
              <Press className="tv-pill" onPress={() => setFilesDest(null)}>
                {t("prisma.files.destReset")}
              </Press>
            )}
          </div>
          {local && (
            <div className="tvf-files-sec">
              <span className="lbl">{t("prisma.files.thisPc")}</span>
              {local.items.length === 0 ? (
                <p className="tvf-files-note">{t("prisma.files.emptyLocal")}</p>
              ) : (
                local.items.map((item) => (
                  <div className="tvf-files-card" key={item.id}>
                    <div className="tvf-files-row">
                      <div className="tvf-files-meta">
                        <b>{item.name}</b>
                        <small className="mono">
                          {item.isDir
                            ? `${formatBytes(item.bytes)} · ${t("prisma.files.dirCount", { count: item.fileCount })}`
                            : formatBytes(item.bytes)}
                        </small>
                      </div>
                      <Press
                        className="tv-pill"
                        onPress={() => {
                          if (!filesBusy) void runFiles(() => fileActions.remove(item.id));
                        }}
                      >
                        {t("prisma.files.remove")}
                      </Press>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
          <div className="tvf-files-sec">
            <span className="lbl">{t("prisma.files.peers")}</span>
            {remotes.length === 0 ? (
              <p className="tvf-files-note">{t("prisma.files.noPeers")}</p>
            ) : (
              remotes.map((p) => (
                <div className="tvf-files-card" key={p.id}>
                  <div className="tvf-files-top">
                    <b>{p.name}</b>
                    <small>
                      {t(p.inSession ? "prisma.files.inSession" : p.online ? "prisma.files.online" : "prisma.files.offline")}
                      {p.online && routeLabel(p.route, t) ? ` · ${routeLabel(p.route, t)}` : ""}
                    </small>
                  </div>
                  {!p.allowed ? (
                    <div className="tvf-files-warn-row">
                      <p className="tvf-files-warn">{t("prisma.files.allowHint")}</p>
                      <Press
                        className="tv-pill"
                        onPress={() => void appApi.prismaOpenPage("share").catch(fail)}
                      >
                        {t("prisma.files.openPrisma")}
                      </Press>
                    </div>
                  ) : p.items.length === 0 ? (
                    <p className="tvf-files-note">{t(p.online ? "prisma.files.emptyPeer" : "prisma.files.emptyPeerOffline")}</p>
                  ) : (
                    p.items.map((item) => (
                      <div className="tvf-files-row" key={item.id}>
                        <div className="tvf-files-meta">
                          <b>{item.name}</b>
                          <small className="mono">{formatBytes(item.bytes)}</small>
                        </div>
                        <Press
                          className="tv-pill"
                          disabled={filesBusy || !p.online}
                          onPress={() => {
                            if (!filesBusy && p.online) void runFiles(() => fileActions.download(p.id, item.id, filesDest));
                          }}
                        >
                          {t("prisma.files.download")}
                        </Press>
                      </div>
                    ))
                  )}
                </div>
              ))
            )}
          </div>
          <div className="tvf-files-sec">
            <span className="lbl">{t("prisma.files.transfers")}</span>
            {f.transfers.length === 0 ? (
              <p className="tvf-files-note">{t("prisma.files.noTransfers")}</p>
            ) : (
              f.transfers.map((tx) => {
                const active = isActiveTransfer(tx);
                const pct = transferPercent(tx);
                return (
                  <div className="tvf-files-card" key={tx.id}>
                    <div className="tvf-files-row">
                      <div className="tvf-files-meta">
                        <b>{tx.name}</b>
                        <small className="mono">
                          {t(`prisma.files.state.${tx.state}`)} · {pct}%
                          {active && tx.rateBps > 0 ? ` · ${formatSpeed(tx.rateBps)}` : ""}
                        </small>
                      </div>
                      {active && (
                        <Press
                          className="tv-pill"
                          onPress={() => {
                            if (!filesBusy) void runFiles(() => fileActions.cancel(tx.id));
                          }}
                        >
                          {t("prisma.files.cancel")}
                        </Press>
                      )}
                    </div>
                    {(active || tx.totalBytes > 0) && (
                      <div className="pf-bar" aria-hidden>
                        <span className="pf-fill" style={{ ["--p" as string]: pct / 100 }} />
                      </div>
                    )}
                    {tx.error && <p className="tvf-files-warn">{tx.error}</p>}
                  </div>
                );
              })
            )}
          </div>
        </div>
      );
    }
  } else if (on && profile) {
    right = (
      <div className="tvf-prof">
        <header className="ta-head">
          <h2>{t("social.profile.title")}</h2>
          <span className="sub">{t("social.tv.photoDesktop")}</span>
        </header>
        <div className="lbl">{t("social.profile.name")}</div>
        <Press className="tvf-field" onPress={() => setKb("name")}>
          {myName}
        </Press>
        <div className="lbl">{t("social.profile.status")}</div>
        <div className="quick">
          {STATUSES.map((s) => (
            <Press key={s} className={cx("tv-pill", s === myStatus && "full")} onPress={() => setStatus(s)}>
              {t(`social.status.${s}`)}
            </Press>
          ))}
        </div>
        {(myStatus === "busy" || myStatus === "invisible") && <small>{t(`social.status.${myStatus}Hint`)}</small>}
        <div className="lbl">{t("social.profile.note")}</div>
        <Press
          className="tvf-field"
          data-note=""
          onPress={() => setKb("note")}
          onAlt={() => {
            setErr("");
            save({ note: "" }).catch(fail);
          }}
        >
          {mine?.note || <span className="ph">{t("social.profile.notePh")}</span>}
        </Press>
      </div>
    );
  } else if (!on) {
    right = (
      <div className="tvf-empty">
        <h2>{t("social.first.title")}</h2>
        <p>{t("social.first.lead")}</p>
        <Press className="tv-pill full" onPress={() => setKb("text")}>
          {t("social.first.enable")}
        </Press>
      </div>
    );
  } else if (adding) {
    right = (
      <div className="tvf-add">
        <AddFriend initial={initialLink} />
      </div>
    );
  } else if (cur) {
    const inCall = call?.conv === cur.id;
    right = (
      <>
        <header className="ta-head" key={`h-${cur.id}`}>
          {cur.game && <GameArt game={cur.game} url={art(cur.game)} className="bgart" />}
          {inCall && (
            <span className="lbl live">
              <Eq />
              {t("social.voice.inVoice")}
            </span>
          )}
          <h2>{cur.name}</h2>
          <span className="sub">{cur.sub}</span>
        </header>
        {inCall && (
          <div className="tv-voice">
            {call.members.map((m, i) => {
              const tileGame = i === 0 ? (status.data?.myGame ?? undefined) : (pres[m.nodeId]?.game ?? undefined);
              return (
                <VoiceTile
                  key={m.nodeId}
                  member={m}
                  me={i === 0}
                  name={names[m.nodeId] ?? t("social.unknown")}
                  size={88}
                  game={tileGame}
                  artUrl={art(tileGame)}
                />
              );
            })}
          </div>
        )}
        <MessageList key={`m-${cur.id}`} conv={cur.id} me={me} names={names} size="tv" />
        <Typing typers={typers} size="tv" />
        {canShareInvite && (
          <div className="tvf-invite-bar">
            <Press className="tv-pill" onPress={() => sendInvite("watch")}>
              {t("social.share.watchMode")}
            </Press>
            <Press className="tv-pill" onPress={() => sendInvite("play")}>
              {t("social.share.playMode")}
            </Press>
          </div>
        )}
        <div className="quick">
          {QUICK.map((k) => (
            <Press key={k} className="tv-pill" onPress={() => send(t(`social.quick.${k}`))}>
              {t(`social.quick.${k}`)}
            </Press>
          ))}
        </div>
      </>
    );
  } else {
    right = (
      <div className="tvf-empty">
        <p>{t("social.page.noFriends")}</p>
      </div>
    );
  }

  const onReq = !!root.current?.contains(focus.focused) && !!focus.focused?.classList.contains("req");

  const lblOf: Record<Sec, string> = {
    playing: t("social.list.playingSec"),
    groups: t("social.list.groups"),
    online: t("social.list.onlineSec"),
    offline: t("social.list.offlineSec"),
  };

  return (
    <div ref={root} className="tv-screen ta social-tv entering">
      <aside className="ta-side">
        {(on || hasFiles) && (
          <ul className="ta-list" data-sy data-pad="40">
            {on && (
              <>
                <Press as="li" className={cx("ta-row", profile && "sel")} aria-label={t("social.profile.edit")} onPress={() => setMode("profile")}>
                  <Avatar id={me} name={myName} photo={photoOf(mine?.avatar)} size={64} presence={myDot(myStatus)} />
                  <span className="tx">
                    <b>{myName}</b>
                    <small>
                      {t(`social.status.${myStatus}`)}
                      {mine?.note ? ` · ${mine.note}` : ""}
                    </small>
                  </span>
                </Press>
                <Press as="li" className={cx("ta-row sm", adding && "sel")} onPress={() => setMode("add")}>
                  <UserPlusIcon />
                  <span className="tx">
                    <b>{t("social.add.title")}</b>
                  </span>
                </Press>
              </>
            )}
            {hasFiles && (
              <Press
                as="li"
                data-conv="files"
                className={cx("ta-row sm", showFiles && "sel")}
                onPress={() => setMode("files")}
              >
                <FilesIcon />
                <span className="tx">
                  <b>{t("prisma.files.openPanel")}</b>
                  <small>{t(filesData?.active ? "prisma.files.on" : "prisma.files.off")}</small>
                </span>
                {filesActiveCount > 0 ? <b className="badge">{filesActiveCount}</b> : null}
              </Press>
            )}
            {on && asks.map((f) => (
              <Press
                as="li"
                key={`r-${f.nodeId}`}
                className="ta-row req"
                onPress={() => void socialAnswer(f.nodeId, true).then(refresh, fail)}
                onAlt={() => void socialAnswer(f.nodeId, false).then(refresh, fail)}
              >
                <Avatar id={f.nodeId} name={f.name} size={56} />
                <span className="tx">
                  <b>{f.name}</b>
                  <small>{t("social.notice.request")}</small>
                </span>
                {answerHint}
              </Press>
            ))}
            {on && invites.map((g) => (
              <Press
                as="li"
                key={`g-${g.conv}`}
                className="ta-row req"
                onPress={() =>
                  void socialAnswerGroup(g.conv, true).then(() => {
                    dropGroupInvite(g.conv);
                    refresh();
                  }, fail)
                }
                onAlt={() => void socialAnswerGroup(g.conv, false).then(() => dropGroupInvite(g.conv), fail)}
              >
                <Avatar id={g.conv} name={g.name} size={56} />
                <span className="tx">
                  <b>{g.name}</b>
                  <small>{t("social.req.group", { name: names[g.from] ?? t("social.unknown") })}</small>
                </span>
                {answerHint}
              </Press>
            ))}
            {on && items.map((i, n) => (
              <Fragment key={i.id}>
                {items[n - 1]?.sec !== i.sec && <li className="lbl ta-lbl">{lblOf[i.sec]}</li>}
                <Press
                  as="li"
                  data-conv={i.id}
                  className={cx("ta-row", i.id === curId && "sel", i.off && "off")}
                  onPress={() => {
                    setMode("conv");
                    setSel(i.id);
                  }}
                >
                  {i.game && <GameArt game={i.game} url={art(i.game)} className="bgart" />}
                  <Avatar id={i.av} name={i.name} photo={i.photo} size={56} presence={i.dot} />
                  <span className="tx">
                    <b>{i.name}</b>
                    <small>{i.sub}</small>
                  </span>
                  {unread[i.id] ? <b className="badge">{unread[i.id]}</b> : null}
                </Press>
              </Fragment>
            ))}
          </ul>
        )}
      </aside>
      <section className="ta-chat">
        {right}
        {err && <p className="err-line">{err}</p>}
      </section>
      <HintBar
        items={onReq ? [
          ["confirm", t("social.req.accept")],
          ["details", t("social.req.decline")],
          ["lbrb", t("tv.sections")],
          ["back", t("tv.back")],
        ] : [
          ["confirm", t("tv.select")],
          ...(profile
            ? focus.focused?.dataset.note !== undefined
              ? [["details", t("social.tv.clearNote")] as ["details", string]]
              : []
            : !showFiles && (!on || cur || adding)
              ? [["filters", t(!on ? "social.tv.nickname" : adding ? "social.tv.typeCode" : "social.tv.write")] as ["filters", string]]
              : []),
          ...(on && cur
            ? [
                ["details", t(call?.conv === cur.id ? "social.tv.voiceLeave" : "social.tv.voiceJoin")] as ["details", string],
                ["ltrt", t("social.tv.scroll")] as ["ltrt", string],
              ]
            : []),
          ["lbrb", t("tv.sections")],
          ["back", t("tv.back")],
        ]}
      />
      {kb && (
        <KbLayer
          label={t(
            kb === "name"
              ? "social.profile.name"
              : kb === "note"
                ? "social.profile.note"
                : !on
                  ? "social.tv.nickname"
                  : adding
                    ? "social.tv.typeCode"
                    : "social.tv.write",
          )}
          initial={kb === "name" ? myName : kb === "note" ? (mine?.note ?? "") : ""}
          onDone={typed}
          onClose={() => setKb(null)}
        />
      )}
    </div>
  );
}
