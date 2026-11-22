import { useState } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useCandidates, useChooseCandidate, useGame } from "../../data/queries";
import type { Candidate } from "../../data/types";
import Button from "../../ui/Button";
import GeneratedCover from "../../ui/GeneratedCover";
import Skeleton from "../../ui/Skeleton";
import DialogFrame from "./DialogFrame";

export function Cover({ c }: { c: Candidate }) {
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

/** Os candidatos com capa, ano, provedor e confiança, cada um com "Escolher". */
export function CandidateList({
  list,
  busy,
  chosen,
  onPick,
}: {
  list: Candidate[];
  busy: boolean;
  /** `provedor:id` do que está sendo gravado. */
  chosen: string | null;
  onPick: (c: Candidate) => void;
}) {
  const t = useT();
  return (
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
            <Button
              className="edit-btn edit-primary"
              aria-label={`${t("candidates.choose")} ${c.name}`}
              disabled={busy}
              aria-busy={chosen === key}
              onClick={() => onPick(c)}
            >
              {t("candidates.choose")}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Escolha de metadados:
 os candidatos do núcleo para um jogo que "precisa confirmar". Com `onPick`
 * (o "Baixar metadados" do Editar jogo) só devolve o escolhido, sem gravar; `providers` filtra a lista.
 */
export default function CandidatesDialog({
  id,
  onClose,
  onPick,
  providers,
}: {
  id: number;
  onClose: () => void;
  onPick?: (c: Candidate) => void;
  providers?: string[];
}) {
  const t = useT();
  const game = useGame(id);
  const cands = useCandidates(id);
  const choose = useChooseCandidate();
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const list = (cands.data ?? []).filter((c) => !providers || providers.includes(c.provider));
  const title = game.data ? `${t("candidates.title")} · ${game.data.name}` : t("candidates.title");

  function pick(c: Candidate) {
    if (onPick) return onPick(c);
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
          <Button variant="outline" className="edit-btn" onClick={() => void cands.refetch()}>
            {t("common.retry")}
          </Button>
        </>
      )}
      {cands.isSuccess && list.length === 0 && (
        <p className="dialog-note" role="status">
          {t("candidates.empty")}
        </p>
      )}
      {list.length > 0 && <p className="dialog-note">{t("candidates.intro")}</p>}
      <CandidateList list={list} busy={choose.isPending} chosen={chosen} onPick={pick} />
      {error && (
        <p className="dialog-error" role="alert" data-testid="candidates-error">
          {error}
        </p>
      )}
    </DialogFrame>
  );
}
