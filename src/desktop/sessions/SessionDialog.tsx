import { getLang, useT } from "../../data/i18n";
import { useAfkMode, useSessions } from "../../data/queries";
import { gameFileName, toCsv } from "../../data/sessions";
import Button from "../../ui/Button";
import LoadError from "../../ui/LoadError";
import Skeleton from "../../ui/Skeleton";
import DialogFrame from "../edit/DialogFrame";
import { useLibrary } from "../LibraryContext";
import { inPeriod, useExportCsv, useGameMap, useNow, usePeriod } from "./hooks";
import SessionsView from "./SessionsView";

/** As sessões de um jogo, aberto pela página dele. */
export default function SessionDialog({ gameId, gameName, onClose }: { gameId: number; gameName: string; onClose: () => void }) {
  const t = useT();
  const lib = useLibrary();
  const q = useSessions(gameId);
  const history = q.data ?? [];
  const now = useNow();
  const mode = useAfkMode();
  const period = usePeriod();
  const games = useGameMap();
  const exportCsv = useExportCsv();
  const { list } = inPeriod(period, history, now);

  return (
    <DialogFrame
      title={t("sessions.dialogTitle", { game: gameName })}
      onClose={onClose}
      className="sess-dialog"
      testId="session-dialog"
      ready={!q.isLoading}
    >
      {q.isLoading ? (
        <Skeleton height={320} />
      ) : q.isError ? (
        <LoadError error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <SessionsView history={history} gameId={gameId} period={period} now={now} mode={mode} />
      )}
      <div className="edit-actions sess-foot">
        <Button variant="ghost" className="sess-left" onClick={() => lib.openSessions(gameId)}>
          {t("sessions.openTab")}
        </Button>
        <Button variant="outline" onClick={onClose}>
          {t("common.close")}
        </Button>
        <Button
          disabled={list.length === 0}
          onClick={() =>
            void exportCsv(gameFileName(gameName, getLang()), () => toCsv(list, games, getLang(), mode, now))
          }
        >
          {t("sessions.export")}
        </Button>
      </div>
    </DialogFrame>
  );
}
