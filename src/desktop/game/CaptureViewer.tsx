import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import * as api from "../../data/api";
import { assetUrl } from "../../data/assets";
import { errorText } from "../../data/errors";
import { formatRelativeDay } from "../../data/format";
import { t as tr, useT } from "../../data/i18n";
import type { Capture, CaptureOrigin } from "../../data/types";
import Button from "../../ui/Button";
import { useFocusTrap } from "../../ui/focusTrap";
import { DUR, EASE_SMOOTH } from "../../ui/motion";
import { useToast } from "../../ui/Toast";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, PlayIcon } from "../../ui/icons";

const LABELS: Record<Exclude<CaptureOrigin, "official" | "folder">, string> = {
  steam: "STEAM",
  game_bar: "GAME BAR",
  prisma: "PRISMA",
};

export function originLabel(o: CaptureOrigin): string {
  if (o === "official") return tr("captures.officialBadge");
  if (o === "folder") return tr("captures.folderBadge");
  return LABELS[o];
}

export function formatDuration(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Tela inteira dentro do app. Setas navegam, Esc fecha só o visualizador; o foco fica preso
 * dentro dele e volta à miniatura pelo pai. A lista pode encolher com ele aberto (capturas
 * apagadas): o índice é limitado ao tamanho dela, e lista vazia fecha o visualizador.
 */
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
  const [rawIndex, setIndex] = useState(start);
  const [src, setSrc] = useState<string | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const count = captures.length;
  const index = Math.max(0, Math.min(rawIndex, count - 1));
  const cap: Capture | undefined = captures[index];
  const empty = cap === undefined;

  useFocusTrap(rootRef);
  useEffect(() => rootRef.current?.focus(), []);

  // Lista esvaziou com o visualizador aberto: fecha.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (empty) closeRef.current(0);
  }, [empty]);

  useEffect(() => {
    if (!cap) return;
    let alive = true;
    const thumb = assetUrl(cap.thumbPath);
    setSrc(undefined);
    if (cap.kind === "image" && cap.origin !== "official" && cap.path) {
      api
        .capturePreview(gameId, cap.path)
        .then((p) => alive && setSrc(assetUrl(p)))
        .catch((e: unknown) => {
          if (!alive) return;
          // Sem a prévia, a miniatura no lugar: o visualizador nunca fica em branco.
          setSrc(thumb);
          toast.show(errorText(e), { tone: "error" });
        });
    } else {
      setSrc(thumb);
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, cap]);

  if (!cap) return null;

  function step(d: number) {
    setIndex(Math.min(count - 1, Math.max(0, index + d)));
  }

  async function openExternal() {
    if (!cap?.path) return;
    try {
      await api.openCapture(gameId, cap.path);
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    }
  }

  const now = Math.floor(Date.now() / 1000);
  return (
    <motion.div
      ref={rootRef}
      className="viewer"
      // A entrada dos diálogos: opacidade e escala 0.96 em DUR.fast.
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: DUR.fast, ease: EASE_SMOOTH }}
      role="dialog"
      aria-modal="true"
      aria-label={t("captures.viewer")}
      tabIndex={-1}
      onKeyDown={(e) => {
        // Nenhuma tecla daqui chega aos atalhos da página atrás (Enter jogaria, Esc voltaria).
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          onClose(index);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          step(-1);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          step(1);
        } else if (e.key === "Enter") {
          // Enter num botão aciona o botão; fora deles não faz nada.
          const target = e.target instanceof HTMLElement ? e.target : null;
          if (!target?.closest("button, a")) e.preventDefault();
        }
      }}
    >
      <div className="viewer-bar">
        <span className="viewer-info mono" data-testid="viewer-info">
          {originLabel(cap.origin)}
          {cap.takenAt !== null && ` · ${formatRelativeDay(cap.takenAt, now)}`}
          {` · ${index + 1}/${count}`}
        </span>
        <span className="viewer-actions">
          {cap.path && cap.origin !== "official" && (
            <Button variant="outline" className="viewer-btn" onClick={openExternal}>
              {t("captures.openWindows")}
            </Button>
          )}
          <Button
            variant="icon"
            className="viewer-btn"
            aria-label={t("common.close")}
            onClick={() => onClose(index)}
          >
            <CloseIcon />
          </Button>
        </span>
      </div>
      <div className="viewer-stage">
        <Button
          variant="icon"
          className="viewer-nav"
          aria-label={t("captures.prev")}
          aria-disabled={index === 0}
          onClick={() => step(-1)}
        >
          <ChevronLeftIcon />
        </Button>
        <div className="viewer-frame">
          {src && <img src={src} alt="" data-testid="viewer-img" />}
          {cap.kind === "video" && (
            <span className="viewer-play mono" data-testid="viewer-video">
              <PlayIcon />
              {cap.durationSecs !== null &&
                ` ${formatDuration(cap.durationSecs)}`}
            </span>
          )}
        </div>
        <Button
          variant="icon"
          className="viewer-nav"
          aria-label={t("captures.next")}
          aria-disabled={index === count - 1}
          onClick={() => step(1)}
        >
          <ChevronRightIcon />
        </Button>
      </div>
    </motion.div>
  );
}
