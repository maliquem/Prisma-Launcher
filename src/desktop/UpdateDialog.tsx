import { useEffect, useState, useSyncExternalStore } from "react";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import {
  AUTO_CHECK_KEY,
  checkNow,
  install,
  LAST_CHECK_KEY,
  setPendingUpdate,
  shouldCheck,
  usePendingUpdate,
} from "../data/updates";
import Button from "../ui/Button";
import DialogFrame from "./edit/DialogFrame";

function useVisible(): boolean {
  return useSyncExternalStore(
    (l) => {
      document.addEventListener("visibilitychange", l);
      return () => document.removeEventListener("visibilitychange", l);
    },
    () => document.visibilityState === "visible",
  );
}

/** Confere na abertura (uma vez por dia) e mostra o diálogo só com a janela visível. */
export default function UpdateWatcher() {
  const update = usePendingUpdate();
  const visible = useVisible();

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

  return update && visible ? <UpdateDialog /> : null;
}

function UpdateDialog() {
  const t = useT();
  const update = usePendingUpdate();
  const [progress, setProgress] = useState<{ got: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!update) return null;
  const busy = progress !== null && error === null;
  const close = () => !busy && setPendingUpdate(null);

  async function go() {
    if (!update) return;
    setError(null);
    setProgress({ got: 0, total: 0 });
    try {
      await install(update, (got, total) => setProgress({ got, total }));
    } catch (e) {
      setError(errorText(e));
    }
  }

  const pct = progress && progress.total > 0 ? Math.round((progress.got / progress.total) * 100) : null;
  return (
    <DialogFrame title={t("update.title", { version: update.version })} onClose={close} testId="update-dialog">
      {update.body && <p style={{ whiteSpace: "pre-wrap" }}>{update.body}</p>}
      <p className="set-hint">{t("update.hint")}</p>
      {busy && (
        <progress aria-label={t("update.installing")} value={pct ?? undefined} max={100} style={{ width: "100%" }} />
      )}
      {error && <p role="alert">{t("update.failed", { message: error })}</p>}
      <div className="set-row">
        <Button disabled={busy} onClick={go}>
          {busy ? t("update.installing") : t("update.now")}
        </Button>
        <Button variant="outline" disabled={busy} onClick={close}>
          {t("update.later")}
        </Button>
      </div>
    </DialogFrame>
  );
}
