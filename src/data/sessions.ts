/**
 * Contas das sessões de jogo (spec §5), para a janela e a tela cheia. Tempos em segundos UTC;
 * dias, semanas, meses e horas no fuso local.
 */
import type { SessionRow } from "./types";

/** Chaves das configurações (spec §2). */
export const SESSION_KEYS = {
  afk: "sessions.afk",
  minutes: "sessions.afk_minutes",
  mode: "sessions.afk_mode",
  background: "sessions.afk_background",
  goal: "sessions.goal_week_secs",
} as const;

export type AfkMode = "discount" | "apart";
export const asAfkMode = (v: string): AfkMode => (v === "apart" ? "apart" : "discount");

export const PERIODS = ["week", "month", "3m", "6m", "year", "all", "custom"] as const;
export type Period = (typeof PERIODS)[number];

/** `[from, to)`. */
export interface Range {
  from: number;
  to: number;
}
export type Unit = "day" | "week" | "month" | "year";
export interface Bucket extends Range {
  unit: Unit;
}
/** Datas do período personalizado, `AAAA-MM-DD`, as duas inclusive. */
export interface CustomDates {
  from: string;
  to: string;
}

const DAYS = { week: 7, month: 30, "3m": 91, "6m": 182, year: 365 } as const;

/** Meia-noite local do dia de `t`, mais `offset` dias (calendário local, vale no horário de verão). */
export function dayStart(t: number, offset = 0): number {
  const d = new Date(t * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime() / 1000;
}
export function monthStart(t: number, offset = 0): number {
  const d = new Date(t * 1000);
  return new Date(d.getFullYear(), d.getMonth() + offset, 1).getTime() / 1000;
}
const yearStart = (year: number) => new Date(year, 0, 1).getTime() / 1000;
/** Segunda-feira 00:00 da semana de `t`, mais `offset` semanas. */
export function weekStart(t: number, offset = 0): number {
  const dow = (new Date(t * 1000).getDay() + 6) % 7;
  return dayStart(t, -dow + 7 * offset);
}

const pad = (n: number) => String(n).padStart(2, "0");
/** `AAAA-MM-DD` local. */
export function isoDate(t: number): string {
  const d = new Date(t * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** `HH:MM` local. */
export function isoTime(t: number): string {
  const d = new Date(t * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** Data e hora locais (`AAAA-MM-DD`, `HH:MM`) em segundos; `null` se faltar ou não existir. */
export function localTime(date: string, time = "00:00"): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const h = /^(\d{2}):(\d{2})/.exec(time);
  if (!d || !h) return null;
  const at = new Date(+d[1], +d[2] - 1, +d[3], +h[1], +h[2]);
  return at.getDate() === +d[3] ? at.getTime() / 1000 : null;
}

/** O intervalo do período. `first` é o início da sessão mais antiga (para "Tudo"). */
export function periodRange(period: Period, now: number, first: number | null = null, custom?: CustomDates): Range {
  const end = dayStart(now, 1);
  if (period === "all") return { from: dayStart(Math.min(first ?? now, now)), to: end };
  if (period === "custom") {
    const a = custom ? localTime(custom.from) : null;
    const b = custom ? localTime(custom.to) : null;
    // Datas pela metade: o mês, até ela acabar de escolher; invertidas, valem trocadas.
    if (a === null || b === null) return periodRange("month", now);
    return { from: Math.min(a, b), to: dayStart(Math.max(a, b), 1) };
  }
  return { from: dayStart(now, -(DAYS[period] - 1)), to: end };
}

const daysIn = (r: Range) => Math.round((r.to - r.from) / 86400);

/** As colunas do gráfico, da mais antiga à mais nova; a primeira pode ser parcial. */
export function buckets(period: Period, range: Range): Bucket[] {
  const days = daysIn(range);
  let unit: Unit;
  if (period === "week" || period === "month") unit = "day";
  else if (period === "3m" || period === "6m") unit = "week";
  else if (period === "year") unit = "month";
  else if (period === "custom") unit = days <= 31 ? "day" : days <= 26 * 7 ? "week" : "month";
  else {
    const a = new Date(range.from * 1000);
    const b = new Date((range.to - 1) * 1000);
    const months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() + 1;
    unit = months > 36 ? "year" : "month";
  }
  const out: Bucket[] = [];
  if (unit === "week") {
    // Semanas de 7 dias contadas do fim: a última termina hoje.
    for (let to = range.to; to > range.from; to = dayStart(to, -7))
      out.unshift({ unit, from: Math.max(range.from, dayStart(to, -7)), to });
    return out;
  }
  const next =
    unit === "day"
      ? (t: number) => dayStart(t, 1)
      : unit === "month"
        ? (t: number) => monthStart(t, 1)
        : (t: number) => yearStart(new Date(t * 1000).getFullYear() + 1);
  for (let from = range.from; from < range.to; from = next(from))
    out.push({ unit, from, to: Math.min(range.to, next(from)) });
  return out;
}

/** As que começam no intervalo. */
export const inRange = <T extends { startedAt: number }>(sessions: readonly T[], r: Range): T[] =>
  sessions.filter((s) => s.startedAt >= r.from && s.startedAt < r.to);

/** Fim da sessão; a aberta vai até `now`. */
export const endOf = (s: { startedAt: number; endedAt: number | null }, now: number) =>
  Math.max(s.startedAt, s.endedAt ?? now);

/** Segundos ausente, contando o trecho ainda aberto. */
export function afkSecs(s: SessionRow, now: number): number {
  const open = s.afk.reduce((sum, [a, b]) => sum + (b === null ? Math.max(0, endOf(s, now) - a) : 0), 0);
  return Math.min(endOf(s, now) - s.startedAt, s.afkSecs + open);
}

/** Tempo jogado: no modo `discount` sem o ausente; no `apart` o tempo de relógio. */
export const played = (s: SessionRow, mode: AfkMode, now: number): number =>
  endOf(s, now) - s.startedAt - (mode === "discount" ? afkSecs(s, now) : 0);

export interface Segment extends Range {
  afk: boolean;
}

/** A sessão em trechos jogando e ausente, em ordem, sem buracos. */
export function segments(s: SessionRow, now: number): Segment[] {
  const end = endOf(s, now);
  const out: Segment[] = [];
  let at = s.startedAt;
  for (const [a, b] of [...s.afk].sort((x, y) => x[0] - y[0])) {
    const from = Math.max(at, a);
    const to = Math.min(end, b ?? end);
    if (to <= from) continue;
    if (from > at) out.push({ from: at, to: from, afk: false });
    out.push({ from, to, afk: true });
    at = to;
  }
  if (end > at) out.push({ from: at, to: end, afk: false });
  return out;
}

/** Os trechos que contam como jogados no modo escolhido. */
const counted = (s: SessionRow, mode: AfkMode, now: number): Range[] =>
  mode === "discount" ? segments(s, now).filter((g) => !g.afk) : [{ from: s.startedAt, to: endOf(s, now) }];

/** Chama `each` com cada pedaço jogado, cortado nas fronteiras que `next` dá. */
function split(
  sessions: readonly SessionRow[],
  mode: AfkMode,
  now: number,
  next: (t: number) => number,
  each: (from: number, secs: number, s: SessionRow) => void,
): void {
  for (const s of sessions)
    for (const r of counted(s, mode, now))
      for (let t = r.from; t < r.to; ) {
        // `max` protege da hora que o horário de verão repete.
        const b = Math.max(t + 1, next(t));
        each(t, Math.min(r.to, b) - t, s);
        t = b;
      }
}

export interface Totals {
  played: number;
  count: number;
  average: number;
  days: number;
  afk: number;
}

export function totals(sessions: readonly SessionRow[], mode: AfkMode, now: number): Totals {
  let time = 0;
  let afk = 0;
  for (const s of sessions) {
    time += played(s, mode, now);
    afk += afkSecs(s, now);
  }
  const count = sessions.length;
  return {
    played: time,
    count,
    average: count ? Math.round(time / count) : 0,
    days: new Set(sessions.map((s) => dayStart(s.startedAt))).size,
    afk,
  };
}

export interface Ranked {
  gameId: number;
  secs: number;
}

const rank = (m: Map<number, number>): Ranked[] =>
  [...m].map(([gameId, secs]) => ({ gameId, secs })).sort((a, b) => b.secs - a.secs || a.gameId - b.gameId);

/** Jogos por tempo jogado, do maior ao menor. */
export function ranking(sessions: readonly SessionRow[], mode: AfkMode, now: number): Ranked[] {
  const m = new Map<number, number>();
  for (const s of sessions) m.set(s.gameId, (m.get(s.gameId) ?? 0) + played(s, mode, now));
  return rank(m);
}

export interface Column {
  bucket: Bucket;
  total: number;
  games: Ranked[];
}

/** O tempo de cada coluna do gráfico, com a parte de cada jogo; quem atravessa a fronteira se divide. */
export function chartColumns(
  sessions: readonly SessionRow[],
  cols: readonly Bucket[],
  mode: AfkMode,
  now: number,
): Column[] {
  const maps = cols.map(() => new Map<number, number>());
  const find = (t: number) => cols.findIndex((c) => t >= c.from && t < c.to);
  const next = (t: number) => cols[find(t)]?.to ?? cols.find((c) => c.from > t)?.from ?? Number.MAX_SAFE_INTEGER;
  split(sessions, mode, now, next, (t, secs, s) => {
    const m = maps[find(t)];
    m?.set(s.gameId, (m.get(s.gameId) ?? 0) + secs);
  });
  return cols.map((bucket, i) => {
    const games = rank(maps[i]);
    return { bucket, games, total: games.reduce((sum, g) => sum + g.secs, 0) };
  });
}

export interface Streak {
  /** Dias seguidos até hoje (ou até ontem, se hoje ainda não teve sessão). */
  current: number;
  record: number;
  /** Primeiro e último dia do recorde (meia-noite local). */
  recordFrom: number | null;
  recordTo: number | null;
}

/** Um dia conta quando uma sessão começa nele. */
export function streak(sessions: readonly SessionRow[], now: number): Streak {
  const days = [...new Set(sessions.map((s) => dayStart(s.startedAt)))].sort((a, b) => a - b);
  const out: Streak = { current: 0, record: 0, recordFrom: null, recordTo: null };
  let run = 0;
  let from = 0;
  for (let i = 0; i < days.length; i++) {
    if (i > 0 && dayStart(days[i - 1], 1) === days[i]) run++;
    else {
      run = 1;
      from = days[i];
    }
    if (run > out.record) Object.assign(out, { record: run, recordFrom: from, recordTo: days[i] });
  }
  const last = days[days.length - 1];
  if (last !== undefined && last >= dayStart(now, -1)) out.current = run;
  return out;
}

export interface Records {
  longest: { session: SessionRow; secs: number } | null;
  bestDay: { from: number; secs: number } | null;
  bestMonth: { from: number; secs: number } | null;
}

function best(m: Map<number, number>): { from: number; secs: number } | null {
  let out: { from: number; secs: number } | null = null;
  for (const [from, secs] of m) if (!out || secs > out.secs) out = { from, secs };
  return out;
}

export function records(sessions: readonly SessionRow[], mode: AfkMode, now: number): Records {
  let longest: Records["longest"] = null;
  for (const session of sessions) {
    const secs = played(session, mode, now);
    if (secs > 0 && (!longest || secs > longest.secs)) longest = { session, secs };
  }
  const days = new Map<number, number>();
  split(sessions, mode, now, (t) => dayStart(t, 1), (t, secs) => {
    const d = dayStart(t);
    days.set(d, (days.get(d) ?? 0) + secs);
  });
  const months = new Map<number, number>();
  for (const [d, secs] of days) {
    const m = monthStart(d);
    months.set(m, (months.get(m) ?? 0) + secs);
  }
  return { longest, bestDay: best(days), bestMonth: best(months) };
}

const nextHour = (t: number) => {
  const d = new Date(t * 1000);
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return d.getTime() / 1000;
};

/** 7 linhas (segunda a domingo) × 24 horas locais, em minutos jogados. */
export function heatmap(sessions: readonly SessionRow[], mode: AfkMode, now: number): number[][] {
  const secs = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  split(sessions, mode, now, nextHour, (t, n) => {
    const d = new Date(t * 1000);
    secs[(d.getDay() + 6) % 7][d.getHours()] += n;
  });
  return secs.map((row) => row.map((n) => Math.round(n / 60)));
}

export interface WeekGoal {
  played: number;
  goal: number;
  /** 0 a 1. */
  ratio: number;
  left: number;
}

/** A semana de segunda a domingo contra a meta; `null` sem meta. */
export function weekGoal(sessions: readonly SessionRow[], mode: AfkMode, now: number, goal: number): WeekGoal | null {
  if (!(goal > 0)) return null;
  const from = weekStart(now);
  let time = 0;
  split(sessions, mode, now, (t) => (t < from ? from : Number.MAX_SAFE_INTEGER), (t, n) => {
    if (t >= from) time += n;
  });
  return { played: time, goal, ratio: Math.min(1, time / goal), left: Math.max(0, goal - time) };
}

export const yearRange = (year: number): Range => ({ from: yearStart(year), to: yearStart(year + 1) });

/** Anos com sessão, do mais novo ao mais antigo. */
export const sessionYears = (sessions: readonly SessionRow[]): number[] =>
  [...new Set(sessions.map((s) => new Date(s.startedAt * 1000).getFullYear()))].sort((a, b) => b - a);

/** O ano que a retrospectiva abre: o atual se tem sessão, senão o mais novo (`years` de `sessionYears`). */
export function reviewYear(years: readonly number[], now: number): number | undefined {
  const current = new Date(now * 1000).getFullYear();
  return years.includes(current) ? current : years[0];
}

export interface YearReview extends Totals {
  year: number;
  /** Jogos com sessão no ano, por tempo. */
  games: Ranked[];
  /** Meia-noite do dia 1º do mês com mais tempo. */
  topMonth: number | null;
  /** Hora local (0 a 23) com mais tempo. */
  topHour: number | null;
  longest: Records["longest"];
  streak: Streak;
  /** Jogos cuja primeira sessão registrada é deste ano. */
  newGames: number;
}

/** `sessions` é a história inteira. */
export function yearReview(sessions: readonly SessionRow[], year: number, mode: AfkMode, now: number): YearReview {
  const range = yearRange(year);
  const list = inRange(sessions, range);
  const hours = new Array<number>(24).fill(0);
  for (const row of heatmap(list, mode, now)) row.forEach((n, h) => (hours[h] += n));
  const topHour = Math.max(...hours);
  const first = new Map<number, number>();
  for (const s of sessions) first.set(s.gameId, Math.min(first.get(s.gameId) ?? Infinity, s.startedAt));
  const r = records(list, mode, now);
  return {
    ...totals(list, mode, now),
    year,
    games: ranking(list, mode, now),
    topMonth: r.bestMonth?.from ?? null,
    topHour: topHour > 0 ? hours.indexOf(topHour) : null,
    longest: r.longest,
    streak: streak(list, now),
    newGames: [...first.values()].filter((t) => t >= range.from && t < range.to).length,
  };
}

const date = (t: number, lang: string, o: Intl.DateTimeFormatOptions) => new Date(t * 1000).toLocaleDateString(lang, o);
/** "27 nov". */
export const dayMonth = (t: number, lang: string) => date(t, lang, { day: "numeric", month: "short" });
/** "sex., 27 nov". */
export const weekDayMonth = (t: number, lang: string) =>
  date(t, lang, { weekday: "short", day: "numeric", month: "short" });

/** O nome de uma coluna do gráfico. `t` é o tradutor. */
export function bucketLabel(
  b: Bucket,
  lang: string,
  t: (key: string, params?: Record<string, string>) => string,
): string {
  if (b.unit === "day") return dayMonth(b.from, lang);
  if (b.unit === "week") return t("sessions.weekOf", { date: dayMonth(b.from, lang) });
  if (b.unit === "month") return date(b.from, lang, { month: "short", year: "numeric" });
  return date(b.from, lang, { year: "numeric" });
}

/** "45 min", "2 h", "2 h 05". */
export function formatDuration(secs: number): string {
  const m = Math.round(Math.max(0, secs) / 60);
  const h = Math.floor(m / 60);
  if (!h) return `${m} min`;
  return m % 60 ? `${h} h ${pad(m % 60)}` : `${h} h`;
}

/** Horas para os números grandes: uma casa abaixo de 10, inteiro acima. */
export function formatHours(secs: number, lang: string): string {
  const h = Math.max(0, secs) / 3600;
  return h.toLocaleString(lang, { maximumFractionDigits: h < 10 ? 1 : 0 });
}

const CSV_HEADER = {
  "pt-BR": "jogo;plataforma;data;inicio;fim;duracao_min;ausente_min;jogado_min;manual;nota",
  en: "game;platform;date;start;end;duration_min;afk_min;played_min;manual;note",
};
type Lang = keyof typeof CSV_HEADER;

function cell(text: string): string {
  // Um nome ou nota que começa assim viraria fórmula no Excel.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export interface CsvGame {
  name: string;
  platforms?: readonly string[];
}

/** CSV para Excel e Planilhas: `;`, BOM, da sessão mais antiga à mais nova. */
export function toCsv(
  sessions: readonly SessionRow[],
  games: ReadonlyMap<number, CsvGame>,
  lang: Lang,
  mode: AfkMode,
  now: number,
): string {
  const min = (secs: number) => String(Math.round(secs / 60));
  const yes = lang === "en" ? ["yes", "no"] : ["sim", "não"];
  const rows = [...sessions]
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((s) => {
      const game = games.get(s.gameId);
      return [
        cell(game?.name ?? String(s.gameId)),
        cell(game?.platforms?.join(", ") ?? ""),
        isoDate(s.startedAt),
        isoTime(s.startedAt),
        s.endedAt === null ? "" : isoTime(s.endedAt),
        min(endOf(s, now) - s.startedAt),
        min(afkSecs(s, now)),
        min(played(s, mode, now)),
        yes[s.manual ? 0 : 1],
        cell(s.note ?? ""),
      ].join(";");
    });
  return `\uFEFF${[CSV_HEADER[lang], ...rows].join("\r\n")}\r\n`;
}

const slug = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");

const FILE_PERIOD = {
  "pt-BR": { week: "semana", month: "mes", "3m": "3-meses", "6m": "6-meses", year: "1-ano", all: "tudo", join: "a" },
  en: { week: "week", month: "month", "3m": "3-months", "6m": "6-months", year: "1-year", all: "all", join: "to" },
};
const word = (lang: Lang) => (lang === "en" ? "sessions" : "sessoes");

/** Nome sugerido ao exportar um jogo. */
export const gameFileName = (game: string, lang: Lang) => `${slug(game) || "game"}-${word(lang)}.csv`;
/** Nome sugerido ao exportar um período de todos os jogos. */
export function periodFileName(period: Period, range: Range, lang: Lang): string {
  const words = FILE_PERIOD[lang];
  const name =
    period === "custom" ? `${isoDate(range.from)}-${words.join}-${isoDate(range.to - 1)}` : words[period];
  return `${word(lang)}-${name}.csv`;
}
/** Nome sugerido ao exportar tudo. */
export const allFileName = (now: number, lang: Lang) => `${word(lang)}-prisma-${isoDate(now)}.csv`;
/** Nome sugerido para o que está na tela: o jogo escolhido ou, em todos, o período. */
export const exportName = (game: string | undefined, period: Period, range: Range, now: number, lang: Lang) =>
  game !== undefined
    ? gameFileName(game, lang)
    : period === "all"
      ? allFileName(now, lang)
      : periodFileName(period, range, lang);
