import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { socialAdd, socialAnswer, socialAnswerGroup, socialEnable, socialSend } from "../../data/social/api";
import { dropGroupInvite, setOpenConversation, useGroupInvites, useTypers, useUnread } from "../../data/social/events";
import { useConversations, useFriends, usePresence, useSocialStatus } from "../../data/social/queries";
import { AddFriend } from "../../social/AddFriend";
import { Avatar } from "../../social/Avatar";
import { directWith, groupFriends } from "../../social/FriendList";
import { MessageList } from "../../social/MessageList";
import { Typing } from "../../social/Typing";
import { VoiceTile } from "../../social/voice/VoiceTile";
import { toggleVoice, useVoiceCall } from "../../data/social/voice";
import "../../social/social.css";
import { useFocus, useFocusAction } from "../focus/Focus";
import type { Action } from "../input/pad";
import { useLayer } from "../overlays/layer";
import { HintBar } from "../ui/HintBar";
import { Keyboard } from "../ui/Keyboard";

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
function KbLayer({ label, onDone, onClose }: { label: string; onDone(v: string): void; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState("");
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
    </div>
  );
}

type Item = { id: string; name: string; av: string; sub: string; off: boolean };

/** Amigos na tela cheia: lista à esquerda, conversa à direita, respostas rápidas, Y escreve, LB/RB troca. */
export function Friends({
  onBack,
  initialConv,
  initialLink,
}: {
  onBack(): void;
  initialConv?: string | null;
  initialLink?: string;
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
  const [adding, setAdding] = useState(!!initialLink);
  const [kb, setKb] = useState(false);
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
      const sub = p?.game
        ? t("social.list.playing", { game: p.game })
        : t(p?.online ? "social.list.online" : "social.list.offline");
      return [{ id: c.id, name: f.name, av: f.nodeId, sub, off: !p?.online }];
    });
    return [...groups, ...people];
  }, [friends, pres, convs, me, t]);

  const cur = adding ? null : (items.find((i) => i.id === sel) ?? items[0] ?? null);
  const curId = cur?.id ?? null;
  useEffect(() => {
    setOpenConversation(curId);
    return () => setOpenConversation(null);
  }, [curId]);

  // Primeiro foco quando a lista chega.
  const ready = status.isSuccess;
  useEffect(() => {
    if (ready && !root.current?.contains(focus.focused)) {
      focus.setFocus(root.current?.querySelector<HTMLElement>("[data-f]"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, items.length]);

  const step = (d: 1 | -1) => {
    if (!items.length) return;
    const i = cur ? items.indexOf(cur) : -1;
    const next = items[(i + d + items.length) % items.length];
    setAdding(false);
    setSel(next.id);
    focus.setFocus(root.current?.querySelector<HTMLElement>(`[data-conv="${next.id}"]`));
  };

  useLayer(root, onBack, (a: Action) => {
    if (kb) return false;
    if (a === "filters" && (!on || cur || adding)) setKb(true);
    else if (a === "prev" && on) step(-1);
    else if (a === "next" && on) step(1);
    else if (a === "details" && on && curId && !adding) {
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
  const typed = (v: string) => {
    setKb(false);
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

  let right: React.ReactNode;
  if (!on) {
    right = (
      <div className="tvf-empty">
        <h2>{t("social.first.title")}</h2>
        <p>{t("social.first.lead")}</p>
        <Pressable className="pill" onPress={() => setKb(true)}>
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
          <Avatar id={cur.av} name={cur.name} size={56} />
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

  return (
    <div ref={root} className="tv-screen tvf social-tv">
      <aside className="tvf-side">
        <h1 className="tv-lbl">{t("nav.friends")}</h1>
        {on && (
          <ul>
            <Pressable as="li" className={adding ? "sel add" : "add"} onPress={() => setAdding(true)}>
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
                onPress={() => void socialAnswer(f.nodeId, true).then(refresh, () => {})}
                onAlt={() => void socialAnswer(f.nodeId, false).then(refresh, () => {})}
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
                onPress={() => {
                  dropGroupInvite(g.conv);
                  void socialAnswerGroup(g.conv, true).then(refresh, () => {});
                }}
                onAlt={() => {
                  dropGroupInvite(g.conv);
                  void socialAnswerGroup(g.conv, false).catch(() => {});
                }}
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
                  setAdding(false);
                  setSel(i.id);
                }}
              >
                <Avatar id={i.av} name={i.name} size={44} />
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
        items={[
          ["confirm", t("tv.select")],
          ["filters", t(!on ? "social.tv.nickname" : adding ? "social.tv.typeCode" : "social.tv.write")],
          ...(on && cur && !adding
            ? [["details", t(call?.conv === cur.id ? "social.tv.voiceLeave" : "social.tv.voiceJoin")] as ["details", string]]
            : []),
          ["lbrb", t("social.tv.switch")],
          ["back", t("tv.back")],
        ]}
      />
      {kb && (
        <KbLayer
          label={t(!on ? "social.tv.nickname" : adding ? "social.tv.typeCode" : "social.tv.write")}
          onDone={typed}
          onClose={() => setKb(false)}
        />
      )}
    </div>
  );
}
