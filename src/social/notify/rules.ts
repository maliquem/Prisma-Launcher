import type { t as T } from "../../data/i18n";
import type { Notice, NoticeType, SocialEvent, SocialSettings } from "../../data/social/types";

export type NoticeCtx = {
  settings: SocialSettings | undefined;
  /** NodeId → apelido. */
  names: Record<string, string>;
  /** Conversa de grupo → nome. */
  groups: Record<string, string>;
  me: string | null;
  openConv: string | null;
  /** O launcher está na frente e com foco. */
  focused: boolean;
  /** Estado anterior do amigo; `undefined` se ainda não se sabe (não avisa no arranque). */
  wasOnline: (nodeId: string) => boolean | undefined;
  /** Jogo que o amigo jogava antes (ou null). */
  wasGame?: (nodeId: string) => string | null | undefined;
};

let seq = 0;
const nid = () => `n${Date.now()}-${++seq}`;

/** Não perturbe e Ocupado calam tudo. */
export const quiet = (s: SocialSettings | undefined) => !!s?.dnd || s?.status === "busy";

const allowed = (s: SocialSettings | undefined, type: NoticeType) => !quiet(s) && s?.notify?.[type] !== false;

/** O aviso para um evento, ou `null` se esse tipo está desligado, com Não perturbe ou já visível. */
export function noticeFor(e: SocialEvent, ctx: NoticeCtx, t: typeof T): Notice | null {
  const name = (id: string) => ctx.names[id] ?? t("social.unknown");
  switch (e.type) {
    case "message": {
      if (e.author === ctx.me || !allowed(ctx.settings, "message")) return null;
      if (ctx.focused && ctx.openConv === e.conv) return null;
      const group = ctx.groups[e.conv];
      return {
        id: nid(),
        kind: "message",
        title: group ? `${name(e.author)} · ${group}` : name(e.author),
        body: "",
        avatarOf: e.author,
        avatarName: name(e.author),
        target: { kind: "conv", conv: e.conv },
      };
    }
    case "friendRequest":
      if (!allowed(ctx.settings, "friendRequest")) return null;
      return {
        id: nid(),
        kind: "request",
        title: e.name,
        body: t("social.notice.request"),
        avatarOf: e.nodeId,
        avatarName: e.name,
        target: { kind: "requests" },
      };
    case "groupInvite":
      if (!allowed(ctx.settings, "group")) return null;
      return {
        id: nid(),
        kind: "invite",
        title: e.name,
        body: t("social.req.group", { name: name(e.from) }),
        avatarOf: e.conv,
        avatarName: e.name,
        target: { kind: "requests" },
      };
    case "presence": {
      // Quem estava offline e entrou, ou quem já estava e abriu um jogo. O primeiro relato de cada um
      // no arranque não avisa.
      const was = ctx.wasOnline(e.nodeId);
      const cameOnline = e.online && was === false;
      const startedGame = e.online && was === true && !!e.game && ctx.wasGame?.(e.nodeId) !== e.game;
      if (!cameOnline && !startedGame) return null;
      if (!allowed(ctx.settings, "online")) return null;
      return {
        id: nid(),
        kind: e.game ? "playing" : "online",
        title: e.game
          ? t("social.notice.playing", { name: name(e.nodeId) })
          : t("social.notice.online", { name: name(e.nodeId) }),
        body: e.game ?? t("social.list.inLauncher"),
        avatarOf: e.nodeId,
        avatarName: name(e.nodeId),
        target: null,
      };
    }
    case "streamRequest":
      if (quiet(ctx.settings)) return null;
      return {
        id: nid(),
        kind: "streamRequest",
        title: t(e.mode === "play" ? "social.notice.streamReqPlay" : "social.notice.streamReqWatch", { name: e.name }),
        body: e.game ?? "",
        avatarOf: e.from,
        avatarName: e.name,
        target: null,
        actions: [
          {
            label: t("social.notice.acceptWatch"),
            primary: e.mode === "watch",
            payload: { type: "replyStreamRequest", nodeId: e.from, reqId: e.id, accepted: true, mode: "watch" },
          },
          {
            label: t("social.notice.acceptPlay"),
            primary: e.mode === "play",
            payload: { type: "replyStreamRequest", nodeId: e.from, reqId: e.id, accepted: true, mode: "play" },
          },
          {
            label: t("social.notice.decline"),
            danger: true,
            payload: { type: "replyStreamRequest", nodeId: e.from, reqId: e.id, accepted: false },
          },
        ],
      };
    case "streamRequestReply":
      if (quiet(ctx.settings)) return null;
      if (e.accepted && e.link) {
        return {
          id: nid(),
          kind: "invite",
          title: t("social.notice.streamReqAccepted", { name: e.name }),
          body: e.game ?? "",
          avatarOf: e.from,
          avatarName: e.name,
          target: null,
          actions: [
            {
              label: t(e.mode === "play" ? "social.invite.joinPlay" : "social.invite.joinWatch"),
              primary: true,
              payload: { type: "openInvite", link: e.link },
            },
          ],
        };
      }
      return {
        id: nid(),
        kind: "message",
        title: t("social.notice.streamReqDeclined", { name: e.name }),
        body: e.game ?? "",
        avatarOf: e.from,
        avatarName: e.name,
        target: null,
      };
    default:
      return null;
  }
}
