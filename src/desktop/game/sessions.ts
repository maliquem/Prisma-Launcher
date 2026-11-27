import type { SessionInfo } from "../../data/types";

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
