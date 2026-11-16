/** Espelho dos tipos do crate `social` e dos comandos do Tauri (serde camelCase). */

export type FriendState = "requestSent" | "requestReceived" | "friend" | "blocked";

export interface Friend {
  nodeId: string;
  name: string;
  avatar: number[] | null;
  relay: string | null;
  state: FriendState;
  lastSeen: number | null;
}

export interface PresenceView {
  online: boolean;
  game: string | null;
  since: number | null;
  voice: string | null;
}

export type ConvKind = "direct" | "group";

export interface Conversation {
  id: string;
  kind: ConvKind;
  name: string;
  owner: string | null;
  members: string[];
}

export type Delivery = "sent" | "queued" | "delivered";

export type MsgKind =
  | { type: "text" }
  | { type: "invite"; link: string; game: string | null };

export interface Message {
  id: string;
  conv: string;
  author: string;
  text: string;
  at: number;
  kind: MsgKind;
}

/** Mensagem com a entrega por destinatário: `[mensagem, [[nó, estado]]]`. */
export type MessageRow = [Message, [string, Delivery][]];

export type SocialEvent =
  | { type: "friendsChanged" }
  | { type: "friendRequest"; nodeId: string; name: string }
  | { type: "groupInvite"; conv: string; name: string; from: string }
  | ({ type: "presence"; nodeId: string } & PresenceView)
  | { type: "typing"; conv: string; nodeId: string }
  | { type: "message"; conv: string; id: string; author: string }
  | { type: "delivery"; id: string; peer: string; state: Delivery }
  | { type: "conversationsChanged" }
  | { type: "inviteReady"; conv: string; msgId: string }
  | { type: "error"; code: string };

export interface SocialStatus {
  enabled: boolean;
  nodeId: string | null;
  name: string;
}

export interface MyCode {
  code: string;
  expiresAt: number;
  link: string;
  qrSvg: string;
}

export type NoticeType = "message" | "friendRequest" | "invite" | "group" | "online";

export interface SocialSettings {
  relay?: string | null;
  showGame?: boolean | null;
  name?: string | null;
  notify?: Partial<Record<NoticeType, boolean>> | null;
  dnd?: boolean | null;
}

/** Para onde um aviso leva ao ser clicado. */
export type NoticeTarget = { kind: "conv"; conv: string } | { kind: "requests" };

export type NoticeKind = "message" | "request" | "online" | "playing" | "invite" | "voice" | "delivered";

/** Aviso próprio do launcher (nunca o do Windows). */
export interface Notice {
  id: string;
  kind: NoticeKind;
  title: string;
  body: string;
  /** NodeId (ou conversa) que dá a cor da fotinha. */
  avatarOf: string;
  /** Nome para a inicial da fotinha. */
  avatarName: string;
  target: NoticeTarget | null;
}
