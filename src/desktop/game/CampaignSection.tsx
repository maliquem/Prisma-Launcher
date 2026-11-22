import { openHltbPage } from "../../data/api";
import { campaignPercent, formatPlaytime } from "../../data/format";
import { getLang, useT } from "../../data/i18n";
import { useHltbGame, useHltbStatus } from "../../data/queries";
import type { GameDetail } from "../../data/types";
import Skeleton from "../../ui/Skeleton";
import SectionTitle from "./SectionTitle";

/** Duração da campanha no How Long to Beat (história, com extras, completista) e quanto dela já foi jogado. */
export default function CampaignSection({ game, onOpenSettings }: { game: GameDetail; onOpenSettings: () => void }) {
  const t = useT();
  const status = useHltbStatus().data;
  const q = useHltbGame(game.id);
  // Estado do site ainda não chegou: nada, em vez de piscar o aviso de "desligado".
  if (!status) return null;

  const head = <SectionTitle n="02">{t("section.campaign")}</SectionTitle>;
  const times = q.data;
  let body;
  if (!status.enabled) {
    body = (
      <>
        <p className="ra-state">{t("hltb.off")}</p>
        <button type="button" className="camp-link mono" onClick={onOpenSettings}>
          {t("hltb.openSettings")}
        </button>
      </>
    );
  } else if (q.isLoading) {
    body = <Skeleton height={96} />;
  } else if (q.isError) {
    // Falha da busca (rede, site fora, limite) não é "sem duração": a próxima abertura também tenta de novo.
    body = (
      <>
        <p className="ra-state">{t("hltb.error")}</p>
        <button type="button" className="camp-link mono" onClick={() => void q.refetch()}>
          {t("settings.hltbRetry")}
        </button>
      </>
    );
  } else if (!times || times.main <= 0) {
    body = <p className="ra-state">{t("hltb.none")}</p>;
  } else {
    // As barras seguem a mais longa; a parte jogada é cortada no tamanho da própria barra.
    const longest = Math.max(times.main, times.plus, times.full);
    const rows = [
      { key: "main", label: t("hltb.main"), secs: times.main },
      { key: "plus", label: t("hltb.plus"), secs: times.plus },
      { key: "full", label: t("hltb.full"), secs: times.full },
    ].filter((r) => r.secs > 0);
    const pct = campaignPercent(game.playtimeSecs, times.main) ?? 0;
    body = (
      <div className="camp" data-stale={status.state === "site_changed" || undefined}>
        {rows.map((r) => (
          <div className="camp-row" key={r.key}>
            <span className="camp-name mono">{r.label}</span>
            <span className="camp-bar" aria-hidden>
              <i style={{ width: `${(r.secs / longest) * 100}%` }} />
              <u style={{ width: `${(Math.min(game.playtimeSecs, r.secs) / longest) * 100}%` }} />
            </span>
            <span className="camp-time">{formatPlaytime(r.secs)}</span>
          </div>
        ))}
        <div className="camp-foot mono">
          {game.playtimeSecs > 0 && (
            <span>{t("hltb.you", { time: formatPlaytime(game.playtimeSecs), pct })}</span>
          )}
          <button type="button" className="camp-link" onClick={() => void openHltbPage(times.hltbId)}>
            {t("hltb.open")}
          </button>
          <span>{t("hltb.stale", { date: new Date(times.fetchedAt * 1000).toLocaleDateString(getLang()) })}</span>
        </div>
      </div>
    );
  }

  return (
    <section data-section="campaign">
      {head}
      {body}
    </section>
  );
}
