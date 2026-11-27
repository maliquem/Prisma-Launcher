import { useState } from "react";
import { getLang, useT } from "../../data/i18n";
import { useHltbGame } from "../../data/queries";
import {
  afkSecs,
  buckets,
  chartColumns,
  formatDuration,
  formatHours,
  PERIODS,
  ranking,
  totals,
  type AfkMode,
  type Period,
  type Ranked,
} from "../../data/sessions";
import type { SessionRow } from "../../data/types";
import Button from "../../ui/Button";
import { PencilIcon, PlusIcon, TrashIcon } from "../../ui/icons";
import Segmented from "../../ui/Segmented";
import { inPeriod, useGameColors, useGameMap, type PeriodState } from "./hooks";
import SessionEditDialog, { useDeleteSession } from "./SessionEditDialog";
import SessionList from "./SessionList";
import SessionsChart from "./SessionsChart";
import SessionTimeline from "./SessionTimeline";
import Suggestions from "./Suggestions";
import "../../ui/fields.css";
import "./sessions.css";

/** Quantos jogos aparecem em "Por jogo". */
const TOP = 5;

/**
 * O miolo das sessões, igual no diálogo do jogo e na aba: período, números, gráfico, a lista com a
 * sessão escolhida e as sugestões.
 */
export default function SessionsView({
  history,
  gameId,
  period,
  now,
  mode,
}: {
  /** Todas as sessões do escopo (um jogo ou todos), da mais nova à mais antiga. */
  history: readonly SessionRow[];
  /** `null`: todos os jogos. */
  gameId: number | null;
  period: PeriodState;
  now: number;
  mode: AfkMode;
}) {
  const t = useT();
  const games = useGameMap();
  const name = (id: number) => games.get(id)?.name ?? t("sessions.unknownGame");
  const { range, list } = inPeriod(period, history, now);
  const top = gameId === null ? ranking(list, mode, now) : [];
  const color = useGameColors(top.map((g) => g.gameId));
  const [picked, setPicked] = useState<number | null>(null);
  // `null`: fechado; sem `session`: sessão nova.
  const [editing, setEditing] = useState<{ session?: SessionRow } | null>(null);
  const selected = list.find((s) => s.id === picked) ?? list.find((s) => afkSecs(s, now) > 0) ?? list[0];
  const editGame = editing?.session?.gameId ?? gameId;
  const [askDelete, deleteDialog] = useDeleteSession(selected ? name(selected.gameId) : "");

  const sum = totals(list, mode, now);
  const columns = chartColumns(list, buckets(period.period, range), mode, now);
  const add = gameId !== null && (
    <Button variant="outline" size="sm" onClick={() => setEditing({})}>
      <PlusIcon /> {t("sessions.add")}
    </Button>
  );
  const date = (key: "from" | "to") => (
    <input
      className="field"
      type="date"
      aria-label={t(`sessions.custom.${key}`)}
      value={period.custom[key]}
      onChange={(e) => period.setCustom({ ...period.custom, [key]: e.target.value })}
    />
  );

  return (
    <>
      <div className="sess-view">
        {history.length === 0 ? (
          <div className="sess-empty">
            <p>{t("sessions.emptyAll")}</p>
            {add}
          </div>
        ) : (
          <>
            <div className="sess-controls">
              <Segmented<Period>
                value={period.period}
                label={t("sessions.period")}
                onChange={period.setPeriod}
                options={PERIODS.map((p) => ({ value: p, label: t(`sessions.period.${p}`) }))}
              />
              {period.period === "custom" && (
                <div className="sess-custom">
                  {date("from")}
                  <span aria-hidden>–</span>
                  {date("to")}
                </div>
              )}
            </div>
            <dl className="sess-nums">
              <Num label={t("sessions.num.played")} value={formatDuration(sum.played)} />
              <Num label={t("sessions.num.count")} value={String(sum.count)} />
              <Num label={t("sessions.num.average")} value={formatDuration(sum.average)} />
              <Num label={t("sessions.num.days")} value={String(sum.days)} />
              <Num
                label={t(mode === "discount" ? "sessions.num.afkDiscounted" : "sessions.num.afk")}
                value={formatDuration(sum.afk)}
              />
              {gameId !== null && <HltbNum id={gameId} playtime={games.get(gameId)?.playtimeSecs ?? 0} />}
            </dl>
            <div className="sess-chart">
              <SessionsChart
                key={`${period.period}-${range.from}-${range.to}`}
                columns={columns}
                today={period.period === "week" || period.period === "month"}
                color={gameId === null ? color : undefined}
                name={name}
                axis
              />
            </div>
            <div className="sess-cols">
              <section className="sess-list-col" aria-label={t("sessions.list")}>
                <div className="sess-head">
                  <h3 className="sess-label mono">{t("sessions.list")}</h3>
                  {add}
                </div>
                {list.length === 0 ? (
                  <div className="sess-empty">
                    <p>{t("sessions.emptyPeriod")}</p>
                    {period.period !== "all" && (
                      <Button variant="outline" size="sm" onClick={() => period.setPeriod("all")}>
                        {t("sessions.seeAll")}
                      </Button>
                    )}
                  </div>
                ) : (
                  <SessionList
                    key={period.period}
                    sessions={list}
                    selected={selected?.id ?? null}
                    onSelect={setPicked}
                    mode={mode}
                    now={now}
                    game={gameId === null ? { name, color } : undefined}
                  />
                )}
              </section>
              <div className="sess-side">
                {top.length > 1 && <ByGame games={top.slice(0, TOP)} name={name} color={color} />}
                {selected && (
                  <section className="sess-chosen" aria-label={t("sessions.chosen")}>
                    <h3 className="sess-label mono">{t("sessions.chosen")}</h3>
                    <SessionTimeline
                      key={selected.id}
                      session={selected}
                      now={now}
                      mode={mode}
                      gameName={name(selected.gameId)}
                    />
                    {selected.endedAt !== null && (
                      <div className="sess-actions">
                        <Button variant="outline" size="sm" onClick={() => setEditing({ session: selected })}>
                          <PencilIcon /> {t("sessions.edit")}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => void askDelete(selected)}>
                          <TrashIcon /> {t("common.delete")}
                        </Button>
                      </div>
                    )}
                  </section>
                )}
              </div>
            </div>
            <Suggestions sessions={history} mode={mode} now={now} gameName={gameId === null ? name : undefined} />
          </>
        )}
      </div>
      {/* Fora de `.sess-view`: o contêiner dele prenderia o fundo do diálogo. */}
      {editing && editGame !== null && (
        <SessionEditDialog
          gameId={editGame}
          gameName={name(editGame)}
          session={editing.session}
          onClose={() => setEditing(null)}
        />
      )}
      {deleteDialog}
    </>
  );
}

function Num({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt className="mono">{label}</dt>
      <dd>
        {value}
        {sub && <small>{sub}</small>}
      </dd>
    </div>
  );
}

/** Quanto da história principal (HowLongToBeat) o tempo total do jogo já cobre. */
function HltbNum({ id, playtime }: { id: number; playtime: number }) {
  const t = useT();
  const main = useHltbGame(id).data?.main ?? 0;
  if (main <= 0) return null;
  const total = formatHours(main, getLang());
  const left = main - playtime;
  return (
    <Num
      label={t("sessions.num.hltb")}
      value={`${Math.round((100 * playtime) / main)}%`}
      sub={
        left > 0
          ? t("sessions.num.hltbSub", { total, left: formatHours(left, getLang()) })
          : t("sessions.num.hltbDone", { total })
      }
    />
  );
}

function ByGame({
  games,
  name,
  color,
}: {
  games: readonly Ranked[];
  name: (id: number) => string;
  color: (id: number) => string;
}) {
  const t = useT();
  return (
    <section aria-label={t("sessions.byGame")}>
      <h3 className="sess-label mono">{t("sessions.byGame")}</h3>
      <ul className="sess-bygame">
        {games.map((g) => (
          <li key={g.gameId}>
            <span title={name(g.gameId)}>{name(g.gameId)}</span>
            <b>{formatDuration(g.secs)}</b>
            <i style={{ width: `${(100 * g.secs) / (games[0].secs || 1)}%`, background: color(g.gameId) }} aria-hidden />
          </li>
        ))}
      </ul>
    </section>
  );
}
