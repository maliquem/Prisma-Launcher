import { useEffect, useRef, useState } from "react";
import * as api from "../../data/api";
import { assetUrl } from "../../data/assets";
import { useT } from "../../data/i18n";
import { useCaptures } from "../../data/queries";
import type { Capture } from "../../data/types";
import { PlayIcon } from "../../ui/icons";
import CaptureViewer, { formatDuration, originLabel } from "./CaptureViewer";
import SectionTitle from "./SectionTitle";

type Filter = "all" | "mine" | "official";

export default function CapturesSection({ id }: { id: number }) {
  const t = useT();
  const q = useCaptures(id);
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<number | null>(null);
  const prepared = useRef<number | null>(null);
  const cells = useRef<Map<number, HTMLButtonElement>>(new Map());

  useEffect(() => {
    if (prepared.current === id) return;
    prepared.current = id;
    try {
      Promise.resolve(api.prepareCaptures(id)).catch(() => {});
    } catch {
      /* a lista chega pelo evento capturesUpdated */
    }
  }, [id]);

  const all = q.data ?? [];
  const list: Capture[] = all.filter(
    (c) =>
      filter === "all" || (filter === "official") === (c.origin === "official"),
  );
  // A lista esvaziou (capturas apagadas, filtro): o visualizador não reabre sozinho depois.
  const nothing = list.length === 0;
  useEffect(() => {
    if (nothing) setOpen(null);
  }, [nothing]);

  if (all.length === 0) return null;
  const filters: [Filter, string][] = [
    ["all", t("captures.all")],
    ["mine", t("captures.mine")],
    ["official", t("captures.official")],
  ];

  return (
    <section className="cap-section" data-section="captures">
      <div className="ach-head">
        <SectionTitle n="07">{t("section.captures")}</SectionTitle>
        <div
          className="ach-filters"
          role="group"
          aria-label={t("captures.filter")}
        >
          {filters.map(([k, label]) => (
            <button
              key={k}
              type="button"
              className="ach-filter mono"
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="cap-grid">
        {list.map((c, i) => {
          const thumb = assetUrl(c.thumbPath);
          return (
            <button
              key={`${c.origin}-${c.path ?? c.url ?? i}`}
              ref={(el) => {
                if (el) cells.current.set(i, el);
                else cells.current.delete(i);
              }}
              type="button"
              className="cap-cell"
              data-testid="capture-cell"
              aria-label={`${originLabel(c.origin)} ${c.kind === "video" ? t("captures.video") : t("captures.image")}`}
              onClick={() => setOpen(i)}
            >
              {thumb && <img src={thumb} alt="" draggable={false} />}
              <span className="cap-badge mono" data-testid="capture-badge">
                {originLabel(c.origin)}
              </span>
              {c.kind === "video" && (
                <span className="cap-play mono" data-testid="capture-video">
                  <PlayIcon />
                  {c.durationSecs !== null &&
                    ` ${formatDuration(c.durationSecs)}`}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {open !== null && list.length > 0 && (
        <CaptureViewer
          gameId={id}
          captures={list}
          start={Math.min(open, list.length - 1)}
          onClose={(index) => {
            setOpen(null);
            requestAnimationFrame(() => {
              const cell = cells.current.get(index) ?? cells.current.get(0);
              cell?.focus();
            });
          }}
        />
      )}
    </section>
  );
}
