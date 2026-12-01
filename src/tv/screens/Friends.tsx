import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { socialAdd, socialAnswer, socialAnswerGroup, socialEnable, socialSend } from "../../data/social/api";
import { dropGroupInvite, setOpenConversation, useGroupInvites, useTypers, useUnread } from "../../data/social/events";
import {
  useConversations,
  useFriends,
  usePresence,
  useSocialSave,
  useSocialSettings,
  useSocialStatus,
} from "../../data/social/queries";
import type { Status } from "../../data/social/types";
import { AddFriend } from "../../social/AddFriend";
import { Avatar, type PresenceDot } from "../../social/Avatar";
import { GameArt, useGameArt } from "../../social/GameArt";
import { Eq, UserPlusIcon } from "../../social/icons";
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
  const [mode, setMode] = useState<"conv" | "add" | "profile">(initialLink ? "add" : "conv");
  const adding = mode === "add";
  const profile = mode === "profile";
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
  }, [ready, items.length]);

  // A conversa segue o foco: andar na lista com o direcional já abre a conversa.
  const focusedConv = root.current?.contains(focus.focused) ? focus.focused?.dataset.conv : undefined;
  useEffect(() => {
    if (!focusedConv) return;
    setMode("conv");
    setSel(focusedConv);
  }, [focusedConv]);

  useLayer(root, onBack, (a: Action) => {
    if (kb) return false;
    if (a === "filters" && (!on || cur || adding)) setKb("text");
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

  const myStatus: Status = mine?.status ?? "online";
  const myName = mine?.name || status.data?.name || "";
  let right: React.ReactNode;
  if (on && profile) {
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
        {on && (
          <ul className="ta-list" data-sy data-pad="40">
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
            {asks.map((f) => (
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
            {invites.map((g) => (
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
            {items.map((i, n) => (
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
            : !on || cur || adding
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
