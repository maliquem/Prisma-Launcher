import { useEffect, useState } from "react";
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

/** Rótulo da rede/VPN ativa da conexão com o amigo (`Via`). */
export function viaLabel(via: string | null | undefined, t: typeof T): string | null {
  if (!via) return null;
  if (via === "lan") return t("social.via.lan");
  if (via === "direct") return t("social.via.direct");
  if (via === "relay") return t("social.via.relay");
  return via;
}

/** A foto do amigo como data URL (ou nenhuma). */
export const photoOf = (avatar: Friend["avatar"] | undefined): string | null =>
  avatar ? `data:image/png;base64,${avatar}` : null;

/** Há quanto tempo o jogo está aberto: "38 min" ou "1 h 12" (vazio sem a hora de início). */
export function playedFor(since: number | null | undefined, nowSec: number): string {
  if (!since) return "";
  const m = Math.max(0, Math.floor((nowSec - since) / 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

/** Hora atual em ms, renovada a cada `everyMs` (contagens e cronômetros na tela). */
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

/** Tempo de chamada "01:02:03" desde `sinceMs`. */
export function callTime(sinceMs: number, nowMs: number): string {
  const s = Math.max(0, Math.floor((nowMs - sinceMs) / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}
