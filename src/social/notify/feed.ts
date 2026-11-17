import type { QueryClient } from "@tanstack/react-query";
import { t } from "../../data/i18n";
import { keys } from "../../data/keys";
import {
  socialConversations,
  socialFriends,
  socialMessages,
  socialNotice,
  socialPresence,
  socialSettingsGet,
  socialStatus,
} from "../../data/social/api";
import { openConversation, remoteConversation } from "../../data/social/events";
import { pushNotice } from "../../data/social/notices";
import type { Notice, SocialEvent } from "../../data/social/types";
import { noticeFor, quiet } from "./rules";

/** Último estado de cada amigo, para saber quem acabou de entrar. */
const seen = new Map<string, { online: boolean; game: string | null }>();
let seeded = false;

/** Lê a presença atual uma vez; antes disso nenhum "entrou" é avisado. */
export async function seedPresence(): Promise<void> {
  try {
    const [friends, pres] = await Promise.all([socialFriends(), socialPresence()]);
    for (const f of friends) {
      const p = pres[f.nodeId];
      if (!seen.has(f.nodeId)) seen.set(f.nodeId, { online: !!p?.online, game: p?.game ?? null });
    }
    seeded = true;
  } catch {
    // Social desligado: semeia quando ligar e o próximo evento chegar.
  }
}

const focused = () =>
  typeof document !== "undefined" && document.hasFocus() && document.visibilityState === "visible";

/** Texto da mensagem e se é convite do Prisma (o evento só traz o id). */
async function enrich(n: Notice, e: Extract<SocialEvent, { type: "message" }>, allowInvite: boolean) {
  const rows = await socialMessages(e.conv, null, 10).catch(() => []);
  const m = rows.find(([x]) => x.id === e.id)?.[0];
  if (!m) return n;
  if (m.kind.type === "invite") {
    if (!allowInvite) return null;
    return {
      ...n,
      kind: "invite" as const,
      title: t("social.notice.invite", { name: n.avatarName }),
      body: m.kind.game ?? "",
    };
  }
  return { ...n, body: m.text };
}

/** Monta o aviso do evento (se houver) e pede ao Rust onde mostrar; dentro do launcher, empilha aqui. */
export async function notifyFor(qc: QueryClient, e: SocialEvent): Promise<void> {
  const k = keys.social;
  const was = e.type === "presence" ? seen.get(e.nodeId) : undefined;
  if (e.type === "presence") seen.set(e.nodeId, { online: e.online, game: e.game });
  if (!["message", "friendRequest", "groupInvite", "presence"].includes(e.type)) return;
  try {
    const [settings, status, friends, convs] = await Promise.all([
      // Sempre do Rust: o status pode ter mudado na janela de Amigos (outro cache).
      qc.fetchQuery({ queryKey: k.settings, queryFn: socialSettingsGet, staleTime: 0 }),
      qc.ensureQueryData({ queryKey: k.status, queryFn: socialStatus }),
      qc.ensureQueryData({ queryKey: k.friends, queryFn: socialFriends }),
      qc.ensureQueryData({ queryKey: k.conversations, queryFn: socialConversations }),
    ]);
    let n = noticeFor(
      e,
      {
        settings,
        names: Object.fromEntries(friends.map((f) => [f.nodeId, f.name])),
        groups: Object.fromEntries(convs.filter((c) => c.kind === "group").map((c) => [c.id, c.name])),
        me: status.nodeId,
        // Conversa na frente da janela de Amigos vale como aberta e com foco.
        openConv: remoteConversation() ?? openConversation(),
        focused: remoteConversation() !== null || focused(),
        wasOnline: () => (was ? was.online : seeded ? false : undefined),
        wasGame: () => was?.game ?? null,
      },
      t,
    );
    if (n && e.type === "message") {
      n = await enrich(n, e, !quiet(settings) && settings.notify?.invite !== false);
    }
    if (!n) return;
    const where = await socialNotice(n).catch(() => "inApp" as const);
    if (where === "inApp") pushNotice(n);
  } catch {
    // Sem dados do social (desligado ou fora do Tauri): sem aviso.
  }
}

/** Zera a memória de presença (testes). */
export function resetFeed(): void {
  seen.clear();
  seeded = false;
}
