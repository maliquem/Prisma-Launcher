import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { directWith, groupFriends } from "../../social/FriendList";
import { MessageList } from "../../social/MessageList";
import { dotOf, myDot, photoOf, statusText } from "../../social/presence";
import { STATUSES } from "../../social/ProfileEditor";
import { Typing } from "../../social/Typing";
import { VoiceTile } from "../../social/voice/VoiceTile";
import { toggleVoice, useVoiceCall } from "../../data/social/voice";
import "../../social/social.css";
import { useFocus, useFocusAction } from "../focus/Focus";
import type { Action } from "../input/pad";
import { useLayer } from "../overlays/layer";
import { HintBar } from "../ui/HintBar";
import { Keyboard, KeyboardHints } from "../ui/Keyboard";

/** Respostas de um toque, na ordem do mockup. */
export const QUICK = ["go", "in", "five", "gg", "brb"] as const;

/** Algo da tela que reage ao A (e, se quiser, ao X). */
function Pressable({
  as: Tag = "button",
  className,
  label,
  onPress,
  onAlt,
  children,
  ...rest
}: {
  as?: "button" | "li";
  className?: string;
  label?: string;
  onPress(): void;
  onAlt?(): void;
  children: React.ReactNode;
  [k: `data-${string}`]: string | undefined;
}) {
  const ref = useRef<HTMLButtonElement & HTMLLIElement>(null);
  useFocusAction(ref, (a) => {
    if (a === "confirm") onPress();
    else if (a === "details" && onAlt) onAlt();
    else return false;
    return true;
  });
  return (
    <Tag
      ref={ref}
      {...(Tag === "button" ? { type: "button" as const, tabIndex: -1 } : {})}
      className={className}
      aria-label={label}
      data-f
      onClick={onPress}
      {...rest}
    >
      {children}
    </Tag>
  );
}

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

type Item = { id: string; name: string; av: string; photo: string | null; dot?: PresenceDot; sub: string; off: boolean };

const NAME_MAX = 32;
const NOTE_MAX = 60;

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

  const names: Record<string, string> = { [me]: status.data?.name ?? "" };
  for (const f of friends) names[f.nodeId] = f.name;

  const items = useMemo<Item[]>(() => {
    const { online, offline } = groupFriends(friends, pres);
    const groups = convs
      .filter((c) => c.kind === "group")
      .map((c) => ({
        id: c.id,
        name: c.name,
        av: c.id,
        photo: null,
        sub: t("social.conv.groupSub", {
          n: c.members.length,
          on: c.members.filter((m) => m !== me && pres[m]?.online).length,
        }),
        off: false,
      }));
    const people = [...online, ...offline].flatMap((f) => {
      const c = directWith(convs, f.nodeId);
      if (!c) return [];
      const p = pres[f.nodeId];
      const sub = p?.online ? statusText(p, t("social.list.online"), t) : t("social.list.offline");
      return [{ id: c.id, name: f.name, av: f.nodeId, photo: photoOf(f.avatar), dot: dotOf(p), sub, off: !p?.online }];
    });
    return [...groups, ...people];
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
        <header className="tvf-head">
          <Avatar id={me} name={myName} photo={photoOf(mine?.avatar)} size={56} presence={myDot(myStatus)} />
          <div>
            <h1>{t("social.profile.title")}</h1>
            <small>{t("social.tv.photoDesktop")}</small>
          </div>
        </header>
        <div className="tv-lbl">{t("social.profile.name")}</div>
        <Pressable className="tvf-field" onPress={() => setKb("name")}>
          {myName}
        </Pressable>
        <div className="tv-lbl">{t("social.profile.status")}</div>
        <div className="tvf-quick">
          {STATUSES.map((s) => (
            <Pressable key={s} className="pill" data-on={s === myStatus ? "" : undefined} onPress={() => setStatus(s)}>
              {t(`social.status.${s}`)}
            </Pressable>
          ))}
        </div>
        {(myStatus === "busy" || myStatus === "invisible") && <small>{t(`social.status.${myStatus}Hint`)}</small>}
        <div className="tv-lbl">{t("social.profile.note")}</div>
        <Pressable
          className="tvf-field"
          data-note=""
          onPress={() => setKb("note")}
          onAlt={() => {
            setErr("");
            save({ note: "" }).catch(fail);
          }}
        >
          {mine?.note || <span className="ph">{t("social.profile.notePh")}</span>}
        </Pressable>
      </div>
    );
  } else if (!on) {
    right = (
      <div className="tvf-empty">
        <h2>{t("social.first.title")}</h2>
        <p>{t("social.first.lead")}</p>
        <Pressable className="pill" onPress={() => setKb("text")}>
          {t("social.first.enable")}
        </Pressable>
      </div>
    );
  } else if (adding) {
    right = (
      <div className="tvf-add">
        <AddFriend initial={initialLink} />
      </div>
    );
  } else if (cur) {
    right = (
      <>
        <header className="tvf-head">
          <Avatar id={cur.av} name={cur.name} photo={cur.photo} size={56} presence={cur.dot} />
          <div>
            <h1>{cur.name}</h1>
            <small>{cur.sub}</small>
          </div>
        </header>
        {call?.conv === cur.id && (
          <div className="tvf-voice">
            {call.members.map((m, i) => (
              <VoiceTile
                key={m.nodeId}
                member={m}
                me={i === 0}
                name={names[m.nodeId] ?? t("social.unknown")}
                size={88}
              />
            ))}
          </div>
        )}
        <MessageList conv={cur.id} me={me} names={names} size="tv" />
        <Typing typers={typers} size="tv" />
        <div className="tvf-quick">
          {QUICK.map((k) => (
            <Pressable key={k} className="pill" onPress={() => send(t(`social.quick.${k}`))}>
              {t(`social.quick.${k}`)}
            </Pressable>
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

  return (
    <div ref={root} className="tv-screen tvf social-tv">
      <aside className="tvf-side">
        <h1 className="tv-lbl">{t("nav.friends")}</h1>
        {on && (
          <ul data-sy data-pad="40">
            <Pressable as="li" className={profile ? "sel me" : "me"} label={t("social.profile.edit")} onPress={() => setMode("profile")}>
              <Avatar id={me} name={myName} photo={photoOf(mine?.avatar)} size={44} presence={myDot(myStatus)} />
              <span>
                {myName}
                <small>
                  {t(`social.status.${myStatus}`)}
                  {mine?.note ? ` · ${mine.note}` : ""}
                </small>
              </span>
            </Pressable>
            <Pressable as="li" className={adding ? "sel add" : "add"} onPress={() => setMode("add")}>
              <span className="tvf-plus" aria-hidden>
                +
              </span>
              <span>{t("social.add.title")}</span>
            </Pressable>
            {asks.map((f) => (
              <Pressable
                as="li"
                key={`r-${f.nodeId}`}
                className="req"
                onPress={() => void socialAnswer(f.nodeId, true).then(refresh, fail)}
                onAlt={() => void socialAnswer(f.nodeId, false).then(refresh, fail)}
              >
                <Avatar id={f.nodeId} name={f.name} size={44} />
                <span>
                  {f.name}
                  <small>{t("social.notice.request")}</small>
                </span>
              </Pressable>
            ))}
            {invites.map((g) => (
              <Pressable
                as="li"
                key={`g-${g.conv}`}
                className="req"
                onPress={() =>
                  void socialAnswerGroup(g.conv, true).then(() => {
                    dropGroupInvite(g.conv);
                    refresh();
                  }, fail)
                }
                onAlt={() => void socialAnswerGroup(g.conv, false).then(() => dropGroupInvite(g.conv), fail)}
              >
                <Avatar id={g.conv} name={g.name} size={44} />
                <span>
                  {g.name}
                  <small>{t("social.req.group", { name: names[g.from] ?? t("social.unknown") })}</small>
                </span>
              </Pressable>
            ))}
            {items.map((i) => (
              <Pressable
                as="li"
                key={i.id}
                data-conv={i.id}
                className={[i.id === curId && "sel", i.off && "off"].filter(Boolean).join(" ") || undefined}
                onPress={() => {
                  setMode("conv");
                  setSel(i.id);
                }}
              >
                <Avatar id={i.av} name={i.name} photo={i.photo} size={44} presence={i.dot} />
                <span>
                  {i.name}
                  <small>{i.sub}</small>
                </span>
                {unread[i.id] ? <b className="ct">{unread[i.id]}</b> : null}
              </Pressable>
            ))}
          </ul>
        )}
      </aside>
      <section className="tvf-main">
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
