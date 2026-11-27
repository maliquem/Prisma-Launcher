import { useT } from "../../data/i18n";
import { useAfkMode, useSessions } from "../../data/queries";
import { buckets, chartColumns, periodRange } from "../../data/sessions";
import Button from "../../ui/Button";
import SectionTitle from "../game/SectionTitle";
import { useNow } from "./hooks";
import SessionsChart from "./SessionsChart";

/** A seção 01 da página do jogo: os últimos 30 dias e o caminho para todas as sessões. */
export default function GameSessions({ gameId, onOpen }: { gameId: number; onOpen: () => void }) {
  const t = useT();
  const sessions = useSessions(gameId).data;
  const mode = useAfkMode();
  const now = useNow();
  if (!sessions?.length) return null;
  const columns = chartColumns(sessions, buckets("month", periodRange("month", now)), mode, now);
  return (
    <section data-section="sessions">
      <SectionTitle
        n="01"
        action={
          <Button variant="outline" size="sm" onClick={onOpen}>
            {t("sessions.view")}
          </Button>
        }
      >
        {t("section.sessions")}
      </SectionTitle>
      {columns.some((c) => c.total > 0) ? (
        <SessionsChart columns={columns} today axis label={t("chart.label")} />
      ) : (
        <p className="sess-dim">{t("sessions.emptyMonth")}</p>
      )}
    </section>
  );
}
