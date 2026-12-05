import { getLang, t } from "./i18n";
import type { FpsLimit } from "./types";

/** Espaço fino sem quebra (U+202F), separador de milhar. */
const THIN_SPACE = " ";

/** 0 s -> "0M"; 59 s -> "0M"; 3600 s -> "1H 00M"; 45296 s -> "12H 34M". */
export function formatPlaytime(secs: number): string {
  const total = Math.max(0, Math.floor(secs));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h === 0) return `${m}M`;
  return `${h}H ${String(m).padStart(2, "0")}M`;
}

function startOfDay(epochMs: number): number {
  const d = new Date(epochMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Dias de calendário local entre `ts` e `now` (epoch em segundos). */
function dayDiff(ts: number, now: number): number {
  const ms = 24 * 60 * 60 * 1000;
  return Math.round((startOfDay(now * 1000) - startOfDay(ts * 1000)) / ms);
}

/** Hoje, ontem, "há N dias" (até 6) ou a data completa. `ts` e `now` em epoch segundos. */
export function formatRelativeDay(ts: number, now: number): string {
  const n = dayDiff(ts, now);
  if (n <= 0) return t("format.today");
  if (n === 1) return t("format.yesterday");
  if (n < 7) return t("format.daysAgo", { n });
  return new Date(ts * 1000).toLocaleDateString(getLang());
}

/** 1284 -> "1 284" (com espaço fino); números de até 4 dígitos também agrupam. */
export function formatCount(n: number): string {
  const sign = n < 0 ? "-" : "";
  const digits = String(Math.abs(Math.trunc(n)));
  return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, THIN_SPACE);
}

/** Limite de FPS como valor de lista ("off", "auto" ou o número) e de volta. */
export const fpsValue = (f: FpsLimit) => (typeof f === "string" ? f : String(f.manual));
export const fpsParse = (v: string): FpsLimit => (v === "off" || v === "auto" ? v : { manual: Number(v) });

/** Quanto da campanha já foi jogado, em % inteiros; `null` sem tempo de campanha. Pode passar de 100. */
export function campaignPercent(playedSecs: number, mainSecs: number): number | null {
  return mainSecs > 0 ? Math.round((playedSecs / mainSecs) * 100) : null;
}

const SIZE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** Tamanho legível em unidades decimais curtas (ex.: "1,5 MB" ou "1.5 MB"). */
export function formatBytes(bytes: number): string {
  const n = Math.max(0, bytes);
  if (n < 1024) return `${Math.round(n)} B`;
  let v = n;
  let u = 0;
  while (v >= 1024 && u < SIZE_UNITS.length - 1) {
    v /= 1024;
    u++;
  }
  const formatted = v.toLocaleString(getLang(), {
    minimumFractionDigits: v < 10 ? 1 : 0,
    maximumFractionDigits: v < 10 ? 1 : 0,
  });
  return `${formatted} ${SIZE_UNITS[u]}`;
}

export const formatSpeed = (bps: number): string => `${formatBytes(bps)}/s`;
