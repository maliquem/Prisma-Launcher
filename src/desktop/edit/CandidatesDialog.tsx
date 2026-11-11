import { useState } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useCandidates, useChooseCandidate, useGame } from "../../data/queries";
import type { Candidate } from "../../data/types";
import { CornerButton } from "../../ui/Corners";
import GeneratedCover from "../../ui/GeneratedCover";
import Skeleton from "../../ui/Skeleton";
import DialogFrame from "./DialogFrame";

function Cover({ c }: { c: Candidate }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="cand-cover">
      {c.coverUrl && !broken ? (
        <img src={c.coverUrl} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <GeneratedCover name={c.name} />
      )}
    </div>
  );
}

/** Escolha de metadados: os candidatos do núcleo para um jogo que "precisa confirmar". */
export default function CandidatesDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const t = useT();
  const game = useGame(id);
  const cands = useCandidates(id);
  const choose = useChooseCandidate();
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const list = cands.data ?? [];
  const title = game.data ? `${t("candidates.title")} · ${game.data.name}` : t("candidates.title");

  function pick(c: Candidate) {
    setError(null);
    setChosen(`${c.provider}:${c.providerId}`);
    choose.mutate(
      { id, provider: c.provider, providerId: c.providerId },
      {
        onSuccess: onClose,
        onError: (e) => {
          setChosen(null);
          setError(errorText(e));
        },
      },
    );
  }

  return (
    <DialogFrame title={title} onClose={onClose} wide ready={!cands.isPending} testId="candidates-dialog">
      {cands.isPending && <Skeleton height={120} />}
      {cands.isError && (
        <>
          <p className="dialog-error" role="alert">
            {errorText(cands.error)}
          </p>
          <CornerButton className="edit-btn mono" onClick={() => void cands.refetch()}>
            {t("common.retry")}
          </CornerButton>
        </>
      )}
      {cands.isSuccess && list.length === 0 && (
        <p className="dialog-note" role="status">
          {t("candidates.empty")}
        </p>
      )}
      {list.length > 0 && <p className="dialog-note">{t("candidates.intro")}</p>}
      <ul className="cand-list">
        {list.map((c) => {
          const key = `${c.provider}:${c.providerId}`;
          return (
            <li key={key} className="cand-row" data-testid="candidate">
              <Cover c={c} />
              <div className="cand-info">
                <span className="cand-name">{c.name}</span>
                <span className="cand-meta mono">
                  {c.year !== null && <span>{c.year}</span>}
                  <span>{t(`provider.${c.provider}`)}</span>
                  <span data-testid="candidate-confidence">{Math.round(c.confidence * 100)}%</span>
                </span>
              </div>
              <CornerButton
                className="edit-btn edit-primary mono chamfer-sm"
                aria-label={`${t("candidates.choose")} ${c.name}`}
                disabled={choose.isPending}
                aria-busy={chosen === key}
                onClick={() => pick(c)}
              >
                {t("candidates.choose")}
              </CornerButton>
            </li>
          );
        })}
      </ul>
      {error && (
        <p className="dialog-error" role="alert" data-testid="candidates-error">
          {error}
        </p>
      )}
    </DialogFrame>
  );
}
