/** Espelho dos tipos do crate `social` e dos comandos do Tauri (serde camelCase). */

export type FriendState = "requestSent" | "requestReceived" | "friend" | "blocked";

export interface Friend {
  nodeId: string;
  name: string;
  /** Foto PNG em base64 (ou nenhuma). */
  avatar: string | null;
  relay: string | null;
  state: FriendState;
  lastSeen: number | null;
}

/** Disponível, ausente, ocupado (sem avisos) ou invisível (aparece offline). */
export type Status = "online" | "away" | "busy" | "invisible";

export interface PresenceView {
  online: boolean;
  status: Status;
  /** Recado curto (até 60 letras). */
  note: string | null;
  game: string | null;
  since: number | null;
  voice: string | null;
  /** Rede/VPN ativa da conexão (`lan`, `direct`, nome da VPN ou `relay`). */
  via?: string | null;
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
  | { type: "inviteCanceled"; conv: string; msgId: string }
  | { type: "netStatus"; online: boolean }
  | { type: "error"; code: string }
  | { type: "voiceRoster"; conv: string; members: VoiceMember[] }
  | { type: "voiceLevels"; levels: VoiceLevel[] }
  | { type: "voiceError"; code: "device" | "output" | "full" };

/** Quem está na chamada; eu sou sempre o primeiro (sem caminho nem latência). */
export interface VoiceMember {
  nodeId: string;
  muted: boolean;
  path: "direct" | "relay" | null;
  rttMs: number | null;
  via?: string | null;
}

export type HudCorner = "tl" | "tr" | "bl" | "br";

export interface VoiceLevel {
  nodeId: string;
  /** 0 a 1. */
  level: number;
}

export interface AudioDevices {
  inputs: string[];
  outputs: string[];
  /** Sem cancelamento de eco, a tela pede fone de ouvido. */
  echoCancel: boolean;
}

export interface SocialStatus {
  enabled: boolean;
  online: boolean;
  nodeId: string | null;
  name: string;
  maxGroup: number;
  myGame: string | null;
  localOnly: boolean;
  localAddrs: string[];
}

export interface MyCode {
  code: string;
  expiresAt: number;
  link: string;
  qrSvg: string;
  localOnly?: boolean;
}

export type NoticeType = "message" | "friendRequest" | "invite" | "group" | "online";

export interface SocialSettings {
  relay?: string | null;
  localOnly?: boolean | null;
  /** Redes bloqueadas: `direto`, `rele` ou o nome da VPN. */
  netsOff?: string[] | null;
  /** Só leitura: direto, as VPNs deste PC e o relé, na ordem em que são tentadas. */
  networks?: string[] | null;
  showGame?: boolean | null;
  name?: string | null;
  status?: Status | null;
  /** Recado (vazio = nenhum). */
  note?: string | null;
  /** Minha foto, PNG em base64 (vazio = nenhuma). */
  avatar?: string | null;
  notify?: Partial<Record<NoticeType, boolean>> | null;
  dnd?: boolean | null;
  /** Nome do dispositivo; vazio é o padrão do Windows. */
  mic?: string | null;
  speaker?: string | null;
  /** `KeyboardEvent.code` do aperte-para-falar; vazio é voz contínua. */
  pttKey?: string | null;
  noiseSuppress?: boolean | null;
  echoCancel?: boolean | null;
  /** Volume de cada amigo (0 a 2), por NodeId. */
  volumes?: Record<string, number> | null;
  /** Indicador de quem fala por cima dos jogos e o canto (`tl`, `tr`, `bl`, `br`). */
  hud?: boolean;
  hudCorner?: HudCorner;
}

/** Para onde um aviso leva ao ser clicado. */
export type NoticeTarget =
  | { kind: "conv"; conv: string }
  | { kind: "requests" }
  | { kind: "files" }
  /** Link de amigo aberto pelo QR: a tela de adicionar já vem preenchida. */
  | { kind: "add"; link: string };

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
