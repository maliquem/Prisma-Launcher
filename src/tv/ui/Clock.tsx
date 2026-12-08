import { useEffect, useState, type CSSProperties } from "react";
import { useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";

export const CLOCK_FORMAT_KEY = "fullscreen.clock_format";
export const CLOCK_FORMATS = ["24h", "12h"] as const;
export type ClockFormat = (typeof CLOCK_FORMATS)[number];

/** Interpreta o valor salvo; ausente ou desconhecido cai em 24h. */
export const parseClockFormat = (value: string | null | undefined): ClockFormat =>
  value === "12h" ? "12h" : "24h";

/** Formata a hora em 24h (HH:MM) ou 12h (h:MM AM/PM). */
export function formatClockTime(date: Date, format: ClockFormat): string {
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  if (format === "12h") {
    const suffix = hours >= 12 ? "PM" : "AM";
    const h12 = hours % 12 || 12;
    return `${h12}:${minutes} ${suffix}`;
  }
  return `${String(hours).padStart(2, "0")}:${minutes}`;
}

const CLOCK_STYLE: CSSProperties = {
  fontSize: 20,
  fontWeight: 500,
  lineHeight: 1,
  letterSpacing: "0.02em",
  color: "var(--text-2)",
  whiteSpace: "nowrap",
  fontVariantNumeric: "tabular-nums",
  flexShrink: 0,
};

/** Relógio discreto da barra superior da TV; atualiza só na virada do minuto. */
export function TvClock() {
  const t = useT();
  const format = parseClockFormat(useSetting(CLOCK_FORMAT_KEY, "24h").value);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = (d: Date) => {
      const ms = (60 - d.getSeconds()) * 1000 - d.getMilliseconds();
      timer = setTimeout(() => {
        const next = new Date();
        setNow(next);
        arm(next);
      }, Math.max(250, ms));
    };
    arm(new Date());

    const onVisible = () => {
      if (document.hidden) return;
      clearTimeout(timer);
      const next = new Date();
      setNow(next);
      arm(next);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const isoTime = formatClockTime(now, "24h");
  return (
    <time className="tv-clock mono" dateTime={isoTime} aria-label={t("tv.clockLabel")} style={CLOCK_STYLE}>
      {formatClockTime(now, format)}
    </time>
  );
}
