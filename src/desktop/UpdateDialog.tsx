import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { motion } from "motion/react";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { formatBytes } from "../data/format";
import { useT } from "../data/i18n";
import {
  AUTO_CHECK_KEY,
  checkNow,
  currentVersion,
  install,
  LAST_CHECK_KEY,
  setPendingUpdate,
  shouldCheck,
  usePendingUpdate,
  type UpdateEvent,
} from "../data/updates";
import Button from "../ui/Button";
import { useFocusTrap } from "../ui/focusTrap";
import {
  AlertIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  PrismaMark,
  ReloadIcon,
} from "../ui/icons";
import { DUR, EASE_SMOOTH } from "../ui/motion";
import "./edit/edit.css";
import "./update-dialog.css";

type Step = 1 | 2 | 3;
type TaskState = "pending" | "active" | "done" | "error";
type LogTone = "ok" | "cur" | "err";
type LogEntry = { tone: LogTone; text: string };

type ProgressState = {
  got: number;
  total: number;
  event?: UpdateEvent;
};

function useVisible(): boolean {
  return useSyncExternalStore(
    (l) => {
      document.addEventListener("visibilitychange", l);
      return () => document.removeEventListener("visibilitychange", l);
    },
    () => document.visibilityState === "visible",
  );
}

const stripV = (v: string) => v.replace(/^v/i, "");

function parseChangelogLines(body: string): string[] | null {
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const bullets = lines.filter((l) => /^[-*•]\s+/.test(l));
  if (bullets.length > 0 && bullets.length >= lines.length / 2) {
    return bullets.map((l) => l.replace(/^[-*•]\s+/, "").replace(/\*\*/g, ""));
  }
  return null;
}

function ShieldCheckIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M8 1.8l5 2v4.3c0 3.2-2.1 5.3-5 6.2-2.9-.9-5-3-5-6.2V3.8z" />
      <path d="M5.6 8.2l1.6 1.6 3.2-3.2" />
    </svg>
  );
}

/** Confere na abertura (uma vez por dia) e mostra o diálogo só com a janela visível. */
export default function UpdateWatcher() {
  const update = usePendingUpdate();
  const visible = useVisible();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!update) setShown(false);
    else if (visible) setShown(true);
  }, [update, visible]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const now = Math.floor(Date.now() / 1000);
      const [auto, last] = await Promise.all([api.getSetting(AUTO_CHECK_KEY), api.getSetting(LAST_CHECK_KEY)]);
      if (cancelled || !shouldCheck(now, auto, last)) return;
      await api.setSetting(LAST_CHECK_KEY, String(now));
      const found = await checkNow();
      if (!cancelled && found) setPendingUpdate(found);
    })().catch(() => {
      // Sem rede ou sem release: tenta de novo na próxima abertura do dia seguinte.
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return update && shown ? <UpdateDialog /> : null;
}

export function UpdateDialog() {
  const t = useT();
  const update = usePendingUpdate();
  const headingId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const downOnBackdrop = useRef(false);
  const runningRef = useRef(false);
  const [opener] = useState<Element | null>(() => (typeof document === "undefined" ? null : document.activeElement));

  const [step, setStep] = useState<Step>(1);
  const [installedVer, setInstalledVer] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  useFocusTrap(dialogRef);

  useEffect(() => {
    let alive = true;
    currentVersion().then((v) => {
      if (alive && v) setInstalledVer(stripV(v));
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const root = dialogRef.current;
    if (!root) return;
    const first =
      root.querySelector<HTMLElement>("[data-autofocus]") ??
      root.querySelector<HTMLElement>("button:not(:disabled)");
    first?.focus();
  }, [step]);

  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    },
    [opener],
  );

  useEffect(() => {
    if (showDetails && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [logs, showDetails]);

  if (!update) return null;

  const targetVer = stripV(update.version);
  const busy = step === 2 && error === null;
  const close = () => {
    if (!busy) setPendingUpdate(null);
  };

  function pushLog(tone: LogTone, text: string) {
    setLogs((prev) => [...prev, { tone, text }]);
  }

  async function go() {
    if (!update || runningRef.current) return;
    runningRef.current = true;
    setStep(2);
    setError(null);
    setProgress({ got: 0, total: 0 });
    setLogs([{ tone: "cur", text: t("update.log.start", { version: targetVer }) }]);
    let lastLoggedBucket = -1;
    let startedLogged = false;
    let readyLogged = false;
    const markReady = () => {
      if (readyLogged) return;
      readyLogged = true;
      pushLog("ok", t("update.log.relaunching"));
      setStep(3);
    };

    try {
      await install(
        update,
        (got, total, event) => {
          setProgress({ got, total, event });
          if (event === "Started" && !startedLogged) {
            startedLogged = true;
            pushLog(
              "ok",
              total > 0
                ? t("update.log.started", { size: formatBytes(total) })
                : t("update.log.startedUnknown"),
            );
          } else if (event === "Finished") {
            pushLog("ok", t("update.log.finished"));
          } else if (got > 0) {
            if (total > 0) {
              const p = Math.min(100, Math.round((got / total) * 100));
              const bucket = Math.floor(p / 25);
              if (bucket > lastLoggedBucket) {
                lastLoggedBucket = bucket;
                pushLog(
                  "cur",
                  t("update.log.progress", {
                    got: formatBytes(got),
                    total: formatBytes(total),
                    pct: p,
                  }),
                );
              }
            } else if (lastLoggedBucket < 0) {
              lastLoggedBucket = 0;
              pushLog("cur", t("update.log.progressUnknown", { got: formatBytes(got) }));
            }
          }
        },
        markReady,
      );
      markReady();
    } catch (e) {
      runningRef.current = false;
      const msg = errorText(e);
      setError(msg);
      pushLog("err", t("update.log.error", { message: msg }));
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      close();
    }
  }

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.got / progress.total) * 100))
      : progress?.event === "Finished"
        ? 100
        : null;

  const taskStates: [TaskState, TaskState, TaskState] = (() => {
    const finished = progress?.event === "Finished";
    const fullBytes = progress !== null && progress.total > 0 && progress.got >= progress.total;
    if (error !== null) {
      if (finished) return ["done", "done", "error"];
      if (fullBytes) return ["done", "error", "pending"];
      return ["error", "pending", "pending"];
    }
    if (finished) return ["done", "done", "active"];
    if (fullBytes) return ["done", "active", "pending"];
    return ["active", "pending", "pending"];
  })();

  const tasks = [
    { label: t("update.task.download"), state: taskStates[0] },
    { label: t("update.task.verify"), state: taskStates[1] },
    { label: t("update.task.apply"), state: taskStates[2] },
  ];

  const activeTask = tasks.find((tk) => tk.state === "active" || tk.state === "error") ?? tasks[2];
  const bytesLabel =
    progress && progress.total > 0
      ? `${formatBytes(progress.got)} / ${formatBytes(progress.total)}`
      : progress && progress.got > 0
        ? formatBytes(progress.got)
        : "";

  const versionPill = installedVer ? `v${installedVer} → v${targetVer}` : `v${targetVer}`;
  const stepperLabels = [
    t("update.step.available"),
    t("update.step.updating"),
    t("update.step.done"),
  ];
  const bullets = update.body ? parseChangelogLines(update.body) : null;

  return (
    <motion.div
      className="dialog-backdrop"
      onMouseDown={(e) => (downOnBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => e.target === e.currentTarget && downOnBackdrop.current && close()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: DUR.fast } }}
      exit={{ opacity: 0, transition: { duration: DUR.quick } }}
    >
      <motion.div
        ref={dialogRef}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
        exit={{ opacity: 0, scale: 0.98, transition: { duration: DUR.quick, ease: EASE_SMOOTH } }}
        className="dialog update-wizard"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        data-testid="update-dialog"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="uw-head">
          <div className="uw-title">
            <PrismaMark size={16} />
            <span>{t("app.name")}</span>
            <span className="uw-title-sep" aria-hidden>
              ·
            </span>
            <span className="uw-title-sub">{t("update.headerSub")}</span>
            <span className="uw-version-pill">{versionPill}</span>
          </div>
          <Button
            variant="icon"
            size="sm"
            className="dialog-close"
            aria-label={t("common.close")}
            disabled={busy}
            onClick={close}
          >
            <CloseIcon />
          </Button>
        </div>

        <nav className="uw-stepper" aria-label={t("update.stepperLabel")}>
          {stepperLabels.map((label, idx) => {
            const n = idx + 1;
            const st = n < step ? "done" : n === step ? "active" : "pending";
            return (
              <span key={label} style={{ display: "contents" }}>
                <div className="uw-step-item" data-state={st} aria-current={st === "active" ? "step" : undefined}>
                  <span className="uw-step-num" aria-hidden>
                    {st === "done" ? <CheckIcon /> : `0${n}`}
                  </span>
                  <span>{label}</span>
                </div>
                {idx < stepperLabels.length - 1 && (
                  <div className="uw-step-connector" data-done={n < step ? "true" : "false"} aria-hidden />
                )}
              </span>
            );
          })}
        </nav>

        <div className="uw-body">
          {step === 1 && (
            <>
              <div className="uw-banner">
                <div className="uw-gem">
                  <PrismaMark size={34} />
                </div>
                <div>
                  <h2 className="uw-heading" id={headingId}>
                    {t("update.availableTitle")}
                  </h2>
                  <div className="uw-ver-transition">
                    {installedVer && (
                      <>
                        <span className="uw-ver-badge">v{installedVer}</span>
                        <span className="uw-ver-arrow" aria-hidden>
                          →
                        </span>
                      </>
                    )}
                    <span className="uw-ver-badge is-new">v{targetVer}</span>
                  </div>
                </div>
              </div>

              <p className="uw-subtitle">{t("update.availableDesc")}</p>

              {update.body?.trim() && (
                <div className="uw-changelog-box">
                  <h3 className="uw-changelog-title">{t("update.changelogTitle", { version: targetVer })}</h3>
                  <div className="uw-changelog-scroll">
                    {bullets ? (
                      <ul className="uw-changelog-list">
                        {bullets.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="uw-changelog-text">{update.body}</p>
                    )}
                  </div>
                </div>
              )}

              <div className="uw-safe-note">
                <ShieldCheckIcon />
                <span>
                  {t("update.safeNotePrefix")}
                  <code>%AppData%\Prisma Launcher</code>
                  {t("update.safeNoteSuffix")}
                </span>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="uw-progress-head">
                <div>
                  <h2 className="uw-heading" id={headingId}>
                    {t("update.progTitle", { version: targetVer })}
                  </h2>
                  <p className="uw-subtitle">{error ? t("update.progSubError") : t("update.progSub")}</p>
                </div>
                <div className="uw-progress-pct" data-testid="update-pct">
                  {pct !== null ? (
                    <>
                      {pct}
                      <small>%</small>
                    </>
                  ) : (
                    "…"
                  )}
                </div>
              </div>

              <div className="uw-progress-wrap">
                <div
                  className="uw-progress-track"
                  role="progressbar"
                  aria-label={t("update.installing")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct ?? undefined}
                >
                  <div
                    className={`uw-progress-fill${pct === null && !error ? " is-indeterminate" : ""}${error ? " is-error" : ""}`}
                    style={pct !== null ? { width: `${pct}%` } : undefined}
                  />
                </div>
                <div className="uw-progress-meta">
                  <span>{activeTask.label}</span>
                  {bytesLabel && <span className="uw-progress-meta-mono">{bytesLabel}</span>}
                </div>
              </div>

              <ul className="uw-task-list">
                {tasks.map((tk) => (
                  <li key={tk.label} className="uw-task-row" data-state={tk.state}>
                    <span className="uw-task-dot" aria-hidden>
                      {tk.state === "done" ? (
                        <CheckIcon />
                      ) : tk.state === "error" ? (
                        <AlertIcon />
                      ) : tk.state === "active" ? (
                        <span className="uw-task-dot-active" />
                      ) : (
                        <span className="uw-task-dot-idle" />
                      )}
                    </span>
                    <span>{tk.label}</span>
                    <span className="uw-task-status">{t(`update.status.${tk.state}`)}</span>
                  </li>
                ))}
              </ul>

              {error && (
                <div className="uw-error-box" role="alert">
                  <AlertIcon />
                  <span>{t("update.failed", { message: error })}</span>
                </div>
              )}

              <div className="uw-details-bar">
                <button
                  type="button"
                  className="uw-details-toggle"
                  aria-expanded={showDetails}
                  onClick={() => setShowDetails((v) => !v)}
                >
                  <ChevronDownIcon />
                  <span>{showDetails ? t("update.hideDetails") : t("update.showDetails")}</span>
                </button>
              </div>

              <div ref={logRef} className="uw-details-log" hidden={!showDetails} data-testid="update-log">
                {logs.map((entry, idx) => (
                  <div key={idx} className={`uw-log-line is-${entry.tone}`}>
                    {entry.text}
                  </div>
                ))}
              </div>
            </>
          )}

          {step === 3 && (
            <div className="uw-done-stage">
              <div className="uw-done-emblem">
                <PrismaMark size={44} />
                <span className="uw-done-check" aria-hidden>
                  <CheckIcon />
                </span>
              </div>
              <div>
                <h2 className="uw-heading" id={headingId}>
                  {t("update.doneTitle", { version: targetVer })}
                </h2>
                <p className="uw-subtitle">{t("update.restarting")}</p>
              </div>
              <div className="uw-done-summary">
                <div className="uw-summary-cell">
                  <span>{t("update.summaryPrev")}</span>
                  <b>{installedVer ? `v${installedVer}` : "—"}</b>
                </div>
                <div className="uw-summary-cell">
                  <span>{t("update.summaryCurr")}</span>
                  <b>v{targetVer}</b>
                </div>
              </div>
            </div>
          )}
        </div>

        <footer className="uw-footer">
          {step === 1 && (
            <>
              <div className="uw-footer-left">
                <Button variant="ghost" onClick={close}>
                  {t("update.later")}
                </Button>
              </div>
              <div className="uw-footer-right">
                <Button data-autofocus onClick={go}>
                  <span>{t("update.now")}</span>
                  <ArrowRightIcon />
                </Button>
              </div>
            </>
          )}

          {step === 2 && error === null && (
            <>
              <div className="uw-footer-left" />
              <div className="uw-footer-right">
                <Button variant="outline" disabled>
                  {t("update.installing")}
                </Button>
              </div>
            </>
          )}

          {step === 2 && error !== null && (
            <>
              <div className="uw-footer-left">
                <Button variant="outline" onClick={close}>
                  {t("common.close")}
                </Button>
              </div>
              <div className="uw-footer-right">
                <Button data-autofocus onClick={go}>
                  <ReloadIcon />
                  <span>{t("update.retry")}</span>
                </Button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className="uw-footer-left" />
              <div className="uw-footer-right">
                <Button variant="outline" onClick={close}>
                  {t("common.close")}
                </Button>
              </div>
            </>
          )}
        </footer>
      </motion.div>
    </motion.div>
  );
}
