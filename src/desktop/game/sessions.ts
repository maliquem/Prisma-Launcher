import type { SessionInfo } from "../../data/types";

export const DAYS = 30;

/** Meia-noite local do dia de `epochSecs`, mais `offset` dias (calendário local, vale para horário de verão). */
function dayStart(epochSecs: number, offset = 0): number {
  const d = new Date(epochSecs * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime() / 1000;
}

/**
 * Totais em segundos dos últimos 30 dias locais, do mais antigo ao de hoje (último).
 * Sessão que atravessa a meia-noite é dividida entre os dias; sessão aberta conta até `now`.
 * `now` e as sessões em epoch segundos.
 */
export function last30Days(sessions: readonly SessionInfo[], now: number): number[] {
  const totals = new Array<number>(DAYS).fill(0);
  // Início de cada dia da janela, mais o fim da janela (amanhã 00:00).
  const edges = Array.from({ length: DAYS + 1 }, (_, i) => dayStart(now, -(DAYS - 1) + i));
  for (const s of sessions) {
    const start = s.startedAt;
    const end = s.endedAt ?? now;
    if (end <= start) continue;
    for (let i = 0; i < DAYS; i++) {
      const from = Math.max(start, edges[i]);
      const to = Math.min(end, edges[i + 1]);
      if (to > from) totals[i] += to - from;
    }
  }
  return totals;
}

/** Início do dia local (epoch segundos) de cada posição de `last30Days`. */
export function dayStarts(now: number): number[] {
  return Array.from({ length: DAYS }, (_, i) => dayStart(now, -(DAYS - 1) + i));
}

/** A sessão mais recente (maior início), ou `null`. */
export function latestSession(sessions: readonly SessionInfo[]): SessionInfo | null {
  let best: SessionInfo | null = null;
  for (const s of sessions) if (!best || s.startedAt > best.startedAt) best = s;
  return best;
}

/** Duração de uma sessão; a aberta conta até `now`. */
export function sessionSeconds(s: SessionInfo, now: number): number {
  return Math.max(0, (s.endedAt ?? now) - s.startedAt);
}
