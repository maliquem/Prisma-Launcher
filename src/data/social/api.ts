import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { t } from "../i18n";
import type {
  AudioDevices,
  Conversation,
  Friend,
  Message,
  MessageRow,
  MyCode,
  Notice,
  NoticeTarget,
  PresenceView,
  SocialSettings,
  SocialStatus,
} from "./types";

// Um por comando de src-tauri/src/social.rs; argumentos em camelCase (node_id -> nodeId).

export const socialStatus = () => invoke<SocialStatus>("social_status");
export const socialEnable = (name: string) => invoke<void>("social_enable", { name });
export const socialDisable = () => invoke<void>("social_disable");

export const socialMyCode = () => invoke<MyCode>("social_my_code");
export const socialReconnect = () => invoke<boolean>("social_reconnect");
export const socialPeerAddrs = (nodeId: string) => invoke<string[]>("social_peer_addrs", { nodeId });
export const socialSetPeerAddrs = (nodeId: string, addrs: string[]) =>
  invoke<string[]>("social_set_peer_addrs", { nodeId, addrs });
/** Código curto (`7k3m-q9px`) ou link `prisma-launcher://amigo/...`. */
export const socialAdd = (input: string) => invoke<void>("social_add", { input });
/**
 * Link de amigo (QR ou segunda instância): entrega o que já chegou antes de a tela ouvir e o que
 * chegar depois. Devolve a função que para de ouvir.
 */
export function onFriendLink(cb: (link: string) => void): () => void {
  const take = () =>
    void invoke<string | null>("social_take_link")
      .then((link) => link && cb(link))
      .catch(() => undefined);
  take();
  const off = listen("social-open-link", take).catch(() => undefined);
  return () => void off.then((u) => u?.());
}
export const socialAnswer = (nodeId: string, accept: boolean) =>
  invoke<void>("social_answer", { nodeId, accept });
export const socialRemove = (nodeId: string) => invoke<void>("social_remove", { nodeId });
export const socialBlock = (nodeId: string) => invoke<void>("social_block", { nodeId });
export const socialFriends = () => invoke<Friend[]>("social_friends");
export const socialPresence = () =>
  invoke<Record<string, PresenceView>>("social_presence");

export const socialConversations = () => invoke<Conversation[]>("social_conversations");
export const socialMessages = (conv: string, before: number | null = null, limit = 50) =>
  invoke<MessageRow[]>("social_messages", { conv, before, limit });
export const socialSend = (conv: string, text: string) =>
  invoke<Message>("social_send", { conv, text });
export const socialTyping = (conv: string) => invoke<void>("social_typing", { conv });

export const socialCreateGroup = (name: string, members: string[]) =>
  invoke<Conversation>("social_create_group", { name, members });
export const socialInviteGroup = (conv: string, nodeId: string) =>
  invoke<void>("social_invite_group", { conv, nodeId });
export const socialAnswerGroup = (conv: string, accept: boolean) =>
  invoke<void>("social_answer_group", { conv, accept });
export const socialRemoveFromGroup = (conv: string, nodeId: string) =>
  invoke<void>("social_remove_from_group", { conv, nodeId });
export const socialLeaveGroup = (conv: string) => invoke<void>("social_leave_group", { conv });

/** Convite do Prisma na conversa; com jogo aberto, o convite é para o jogo. */
export const socialInvitePrisma = (conv: string) =>
  invoke<void>("social_invite_prisma", { conv });
export const socialOpenInvite = (link: string) => invoke<void>("social_open_invite", { link });

export const socialNotices = (show: boolean) => invoke<void>("social_notices", { show });
/** Pede ao Rust onde mostrar o aviso; na janela própria ele já vai junto. */
export const socialNotice = (notice: Notice) => invoke<"inApp" | "window">("social_notice", { notice });
export const socialNoticeOpen = (target: NoticeTarget | null) =>
  invoke<void>("social_notice_open", { target });
export const socialSettingsGet = () => invoke<SocialSettings>("social_settings_get");
export const socialSettingsSet = (settings: SocialSettings) =>
  invoke<void>("social_settings_set", { settings });

/** Abre (ou traz para a frente) a janela de Amigos; com `conv`, nessa conversa. */
/** Abre a janela de Amigos; `link` (de amigo) abre nela o Adicionar preenchido. */
export const socialOpenFriends = (conv: string | null, link?: string) =>
  invoke<void>("social_open_friends", { conv, link: link ?? null, title: `Prisma Launcher — ${t("nav.friends")}` });
/** Traz a janela principal para a frente (tela cheia). */
export const socialShowMain = () => invoke<void>("social_show_main");

export const socialVoiceJoin = (conv: string) => invoke<void>("social_voice_join", { conv });
export const socialVoiceLeave = () => invoke<void>("social_voice_leave");
export const socialVoiceMute = (muted: boolean) => invoke<void>("social_voice_mute", { muted });
export const socialVoiceDeafen = (deaf: boolean) => invoke<void>("social_voice_deafen", { deaf });
export const socialPttTyping = (typing: boolean) => invoke<void>("social_ptt_typing", { typing });
export const socialAudioDevices = () => invoke<AudioDevices>("social_audio_devices");

let padSent = 0;
/** Tela cheia: o controle mexeu (o Windows não conta o controle no ocioso). No máximo a cada 30 s. */
export function notePadActivity(now = Date.now()): void {
  if (now - padSent < 30_000) return;
  padSent = now;
  void invoke("social_input_activity").catch(() => {});
}
