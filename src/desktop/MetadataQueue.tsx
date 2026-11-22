import { useRef, useState } from "react";
import { assetUrl } from "../data/assets";
import { formatCount } from "../data/format";
import { useT } from "../data/i18n";
import { useMetadataQueue } from "../data/queries";
import type { GameSummary, QueueEntry, QueueResult } from "../data/types";
import Button from "../ui/Button";
import GeneratedCover from "../ui/GeneratedCover";
import LoadError from "../ui/LoadError";
import Popover from "../ui/Popover";
import Skeleton from "../ui/Skeleton";
import { AlertIcon, CheckIcon } from "../ui/icons";
import { useLibrary } from "./LibraryContext";
import { inReview } from "./library";


/** O contador "Metadados 312/2299" da barra de baixo; clicar abre a fila (feitos, atual e próximos). */
export default function MetadataCounter({ ready, total }: { ready: number; total: number }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement | null>(null);
  return (
    <span className="status-pop">
      <Button
        ref={anchor}
        variant="ghost"
        size="sm"
        className="status-link status-counter"
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t("queue.open")}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="label">
          {t("status.metadata")}{" "}
          <b>
            {formatCount(ready)}/{formatCount(total)}
          </b>
        </span>
      </Button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchor} placement="top-start">
        <QueuePanel
          onReview={() => {
            // O foco volta ao contador antes do diálogo abrir: é para ele que a Análise manual o devolve.
            anchor.current?.focus();
            setOpen(false);
          }}
        />
      </Popover>
    </span>
  );
}

function QueuePanel({ onReview }: { onReview: () => void }) {
  const t = useT();
  const q = useMetadataQueue(true);
  const { games, reviewMetadata } = useLibrary();
  const byId = new Map<number, GameSummary>(games.map((g) => [g.id, g]));
  const review = games.filter((g) => inReview(g) && !g.hidden);
  const s = q.data;

  let body;
  if (q.isError) body = <LoadError error={q.error} onRetry={() => void q.refetch()} />;
  else if (!s) body = <Skeleton height={160} />;
  else if (!s.current && s.recent.length === 0 && s.upcoming.length === 0)
    body = <p className="queue-empty">{t("queue.empty")}</p>;
  else
    body = (
      <>
        <Section title={t("queue.previous")} items={s.recent} byId={byId} none={t("queue.noneYet")} />
        <Section
          title={t("queue.current")}
          items={s.current ? [s.current] : []}
          byId={byId}
          none={t("queue.noneNow")}
          now
        />
        <Section
          title={t("queue.next")}
          items={s.upcoming}
          byId={byId}
          none={t("queue.noneNext")}
          more={Math.max(0, s.pending - s.upcoming.length)}
        />
      </>
    );

  return (
    // tabIndex: a lista rola, e o teclado precisa chegar nela (guia, foco visível).
    <div className="queue-pop" role="dialog" tabIndex={0} aria-busy={!s && !q.isError} aria-label={t("queue.title")} data-testid="metadata-queue">
      {review.length > 0 && (
        <Button
          variant="outline"
          size="sm"
          className="queue-review"
          data-testid="queue-review"
          onClick={() => {
            onReview();
            reviewMetadata(review);
          }}
        >
          {t("queue.review", { count: review.length })}
        </Button>
      )}
      {body}
    </div>
  );
}

function Section({
  title,
  items,
  byId,
  none,
  now,
  more = 0,
}: {
  title: string;
  items: QueueEntry[];
  byId: Map<number, GameSummary>;
  none: string;
  now?: boolean;
  more?: number;
}) {
  const t = useT();
  return (
    <section className="queue-sec">
      <h4 className="queue-title mono">{title}</h4>
      {items.length === 0 ? (
        <p className="queue-none">{none}</p>
      ) : (
        <ul className="queue-list">
          {items.map((e) => (
            <li className="queue-row" key={e.gameId} data-now={now || undefined}>
              <Cover entry={e} game={byId.get(e.gameId)} />
              <span className="queue-name" title={e.name}>
                {e.name}
              </span>
              {now && <span className="queue-dot" aria-hidden="true" />}
              {e.result && <Result result={e.result} />}
            </li>
          ))}
        </ul>
      )}
      {more > 0 && <p className="queue-none">{t("queue.more", { count: more })}</p>}
    </section>
  );
}

function Cover({ entry, game }: { entry: QueueEntry; game?: GameSummary }) {
  const src = assetUrl(game?.coverThumb);
  return (
    <span className="queue-cover" aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" /> : <GeneratedCover name={entry.name} />}
    </span>
  );
}

const RESULT_KEY: Record<QueueResult, string> = {
  done: "queue.done",
  no_data: "queue.noData",
  needs_confirm: "queue.needsConfirm",
  error: "queue.error",
};

/** O resultado em texto e ícone, não só em cor (guia 1.5.2). */
function Result({ result }: { result: QueueResult }) {
  const t = useT();
  return (
    <span className="queue-result label" data-result={result}>
      {result === "done" ? <CheckIcon /> : result === "error" ? <AlertIcon /> : null}
      {t(RESULT_KEY[result])}
    </span>
  );
}
