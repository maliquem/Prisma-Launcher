import { useEffect, useRef, useState } from "react";
import * as api from "../../data/api";
import { assetUrl } from "../../data/assets";
import { errorText } from "../../data/errors";
import { formatRelativeDay } from "../../data/format";
import { t as tr, useT } from "../../data/i18n";
import type { Capture, CaptureOrigin } from "../../data/types";
import { CornerButton } from "../../ui/Corners";
import { useToast } from "../../ui/Toast";

const LABELS: Record<Exclude<CaptureOrigin, "official">, string> = {
  steam: "STEAM",
  game_bar: "GAME BAR",
  prisma: "PRISMA",
};

export function originLabel(o: CaptureOrigin): string {
  return o === "official" ? tr("captures.officialBadge") : LABELS[o];
}

export function formatDuration(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Tela inteira dentro do app. Setas navegam, Esc fecha; o foco volta à miniatura pelo pai. */
export default function CaptureViewer({
  gameId,
  captures,
  start,
  onClose,
}: {
  gameId: number;
  captures: Capture[];
  start: number;
  onClose: (index: number) => void;
}) {
  const t = useT();
  const toast = useToast();
  const [index, setIndex] = useState(start);
  const [src, setSrc] = useState<string | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cap = captures[index];

  useEffect(() => rootRef.current?.focus(), []);

  useEffect(() => {
    let alive = true;
    setSrc(undefined);
    if (cap.kind === "image" && cap.origin !== "official" && cap.path) {
      api
        .capturePreview(gameId, cap.path)
        .then((p) => alive && setSrc(assetUrl(p)))
        .catch(
          (e: unknown) => alive && toast.show(errorText(e), { tone: "error" }),
        );
    } else {
      setSrc(assetUrl(cap.thumbPath));
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, cap]);

  function step(d: number) {
    setIndex((i) => Math.min(captures.length - 1, Math.max(0, i + d)));
  }

  async function openExternal() {
    if (!cap.path) return;
    try {
      await api.openCapture(gameId, cap.path);
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    }
  }

  const now = Math.floor(Date.now() / 1000);
  return (
    <div
      ref={rootRef}
      className="viewer"
      role="dialog"
      aria-modal="true"
      aria-label={t("captures.viewer")}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose(index);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          step(-1);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          step(1);
        }
      }}
    >
      <div className="viewer-bar">
        <span className="viewer-info mono" data-testid="viewer-info">
          {originLabel(cap.origin)}
          {cap.takenAt !== null && ` · ${formatRelativeDay(cap.takenAt, now)}`}
          {` · ${index + 1}/${captures.length}`}
        </span>
        <span className="viewer-actions">
          {cap.path && cap.origin !== "official" && (
            <CornerButton className="viewer-btn mono" onClick={openExternal}>
              {t("captures.openWindows")}
            </CornerButton>
          )}
          <CornerButton
            className="viewer-btn mono"
            aria-label={t("common.close")}
            onClick={() => onClose(index)}
          >
            ✕
          </CornerButton>
        </span>
      </div>
      <div className="viewer-stage">
        <CornerButton
          className="viewer-nav mono"
          aria-label={t("captures.prev")}
          disabled={index === 0}
          onClick={() => step(-1)}
        >
          ←
        </CornerButton>
        <div className="viewer-frame">
          {src && <img src={src} alt="" data-testid="viewer-img" />}
          {cap.kind === "video" && (
            <span className="viewer-play mono" data-testid="viewer-video">
              ▶
              {cap.durationSecs !== null &&
                ` ${formatDuration(cap.durationSecs)}`}
            </span>
          )}
        </div>
        <CornerButton
          className="viewer-nav mono"
          aria-label={t("captures.next")}
          disabled={index === captures.length - 1}
          onClick={() => step(1)}
        >
          →
        </CornerButton>
      </div>
    </div>
  );
}
