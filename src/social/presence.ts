import type { t as T } from "../data/i18n";
import type { Friend, PresenceView, Status } from "../data/social/types";
import type { PresenceDot } from "./Avatar";

/** A cor da bolinha: offline, jogando ou o status escolhido. */
export function dotOf(p: PresenceView | undefined): PresenceDot {
  if (!p?.online) return "off";
  if (p.game) return "game";
  return p.status === "away" || p.status === "busy" ? p.status : "on";
}

/** A minha bolinha: invisível aparece como offline. */
export const myDot = (s: Status | null | undefined): PresenceDot =>
  s === "invisible" ? "off" : s === "away" || s === "busy" ? s : "on";

/** A linha de baixo de quem está online: jogo, status e recado (`online` é o texto de Disponível). */
export function statusText(p: PresenceView, online: string, t: typeof T): string {
  const base = p.game
    ? t("social.list.playing", { game: p.game })
    : p.status === "away" || p.status === "busy"
      ? t(`social.status.${p.status}`)
      : online;
  return p.note ? `${base} · ${p.note}` : base;
}

/** A foto do amigo como data URL (ou nenhuma). */
export const photoOf = (avatar: Friend["avatar"] | undefined): string | null =>
  avatar ? `data:image/png;base64,${avatar}` : null;
