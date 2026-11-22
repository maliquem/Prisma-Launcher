import { useEffect, useRef, useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { useCandidateSearch, useCandidates, useConfirmCandidate, useIgnoreGame, useUnignoreGame } from "../data/queries";
import type { Candidate, GameSummary } from "../data/types";
import Button from "../ui/Button";
import LoadError from "../ui/LoadError";
import Skeleton from "../ui/Skeleton";
import { useErrorToast, useToast } from "../ui/Toast";
import { CandidateList, Cover } from "./edit/CandidatesDialog";
import DialogFrame from "./edit/DialogFrame";

type Answer = "confirmed" | "skipped" | "ignored";

/**
 * Análise manual (só na janela): um jogo de cada vez, "Este jogo é X?". Cada resposta é gravada na hora e
 * devolve o jogo à fila; no fim, o resumo. `games` é a lista do momento em que a pessoa abriu.
 */
export default function ReviewDialog({ games, onClose }: { games: GameSummary[]; onClose: () => void }) {
  const t = useT();
  const [i, setI] = useState(0);
  const [tally, setTally] = useState<Record<Answer, number>>({ confirmed: 0, skipped: 0, ignored: 0 });
  const g = games[i];

  function answer(a: Answer) {
    setTally((s) => ({ ...s, [a]: s[a] + 1 }));
    setI((n) => n + 1);
  }

  return (
    <DialogFrame title={t("review.title")} onClose={onClose} wide testId="review-dialog">
      {g ? (
        <Step key={g.id} game={g} n={i + 1} total={games.length} onAnswer={answer} />
      ) : (
        <Summary tally={tally} onClose={onClose} />
      )}
    </DialogFrame>
  );
}

/** O palpite: no jogo de emulador, o do IGDB (é ele que diz qual jogo o SteamGridDB procura). */
function bestOf(g: GameSummary, list: Candidate[]): Candidate | undefined {
  return (g.source === "emulator" ? list.find((c) => c.provider === "igdb") : undefined) ?? list[0];
}

function Step({
  game,
  n,
  total,
  onAnswer,
}: {
  game: GameSummary;
  n: number;
  total: number;
  onAnswer: (a: Answer) => void;
}) {
  const t = useT();
  const toast = useToast();
  const fail = useErrorToast();
  const cands = useCandidates(game.id);
  const confirm = useConfirmCandidate();
  const ignore = useIgnoreGame();
  const unignore = useUnignoreGame();
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const yes = useRef<HTMLButtonElement | null>(null);
  const best = bestOf(game, cands.data ?? []);
  const busy = confirm.isPending || ignore.isPending;

  // Enter = Sim: o foco começa no Sim de cada jogo.
  useEffect(() => {
    if (!choosing) yes.current?.focus();
  }, [best, choosing]);

  function accept(c: Candidate) {
    setError(null);
    setChosen(`${c.provider}:${c.providerId}`);
    confirm.mutate(
      { id: game.id, candidate: c },
      {
        onSuccess: () => onAnswer("confirmed"),
        onError: (e) => {
          setChosen(null);
          setError(errorText(e));
        },
      },
    );
  }

  async function notAGame() {
    setError(null);
    try {
      await ignore.mutateAsync(game.id);
    } catch (e) {
      return setError(errorText(e));
    }
    const exe = game.launch.kind === "exe" ? game.launch.path : undefined;
    toast.show(t("menu.ignored", { name: game.name }), {
      action: {
        label: t("common.undo"),
        onClick: () =>
          void unignore
            .mutateAsync({ source: game.source, sourceId: game.sourceId, exe, name: game.name })
            .catch(fail),
      },
    });
    onAnswer("ignored");
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    if (typing || choosing || busy || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "n" || e.key === "N") {
      e.preventDefault();
      setChoosing(true);
    }
  }

  // "Tales of the Abyss (2005 · PS2 · IGDB)": ano, plataforma e a fonte do palpite.
  const meta = best
    ? [best.year, ...game.platforms, t(`provider.${best.provider}`)].filter((x) => x !== null && x !== undefined).join(" · ")
    : "";

  return (
    <div className="review" onKeyDown={onKeyDown} data-testid="review-step">
      <p className="review-progress mono" aria-live="polite">
        {t("review.progress", { n, total })}
      </p>
      <p className="review-game">
        {t("review.game")} <b title={game.name}>{game.name}</b>
      </p>
      {choosing ? (
        <Choose game={game} cands={cands.data ?? []} busy={busy} chosen={chosen} onPick={accept} onBack={() => setChoosing(false)} />
      ) : cands.isPending ? (
        <Skeleton height={96} />
      ) : cands.isError ? (
        <LoadError error={cands.error} onRetry={() => void cands.refetch()} />
      ) : best ? (
        <div className="review-guess">
          <Cover c={best} />
          <p className="review-question">
            {meta
              ? t("review.questionMeta", { name: best.name, meta })
              : t("review.question", { name: best.name })}
          </p>
        </div>
      ) : (
        <p className="dialog-note" role="status">
          {t("review.none")}
        </p>
      )}
      {error && (
        <p className="dialog-error" role="alert">
          {error}
        </p>
      )}
      <div className="edit-actions review-actions">
        <Button variant="ghost" className="edit-btn edit-danger review-ignore" disabled={busy} onClick={() => void notAGame()}>
          {t("review.ignore")}
        </Button>
        <Button variant="outline" className="edit-btn" disabled={busy} onClick={() => onAnswer("skipped")}>
          {t("review.skip")}
        </Button>
        {!choosing && (
          <Button variant="outline" className="edit-btn" disabled={busy} onClick={() => setChoosing(true)}>
            {t("review.other")}
          </Button>
        )}
        {!choosing && best && (
          <Button
            ref={yes}
            className="edit-btn edit-primary"
            disabled={busy}
            aria-busy={confirm.isPending}
            data-testid="review-yes"
            onClick={() => accept(best)}
          >
            {t("review.yes")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** "Não, escolher outro": os candidatos e a busca por outro nome. */
function Choose({
  game,
  cands,
  busy,
  chosen,
  onPick,
  onBack,
}: {
  game: GameSummary;
  cands: Candidate[];
  busy: boolean;
  chosen: string | null;
  onPick: (c: Candidate) => void;
  onBack: () => void;
}) {
  const t = useT();
  const [text, setText] = useState(game.name);
  const [query, setQuery] = useState("");
  const search = useCandidateSearch(game.id, query);
  const list = query ? (search.data ?? []) : cands;
  return (
    <div className="review-choose">
      <form
        className="review-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(text.trim());
        }}
      >
        <input
          type="text"
          className="field"
          aria-label={t("review.searchLabel")}
          value={text}
          data-autofocus
          autoFocus
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" variant="outline" className="edit-btn" disabled={!text.trim()}>
          {t("review.search")}
        </Button>
        <Button variant="ghost" className="edit-btn" onClick={onBack}>
          {t("review.back")}
        </Button>
      </form>
      {query && search.isPending ? (
        <Skeleton height={96} />
      ) : query && search.isError ? (
        <LoadError error={search.error} onRetry={() => void search.refetch()} />
      ) : list.length === 0 ? (
        <p className="dialog-note" role="status">
          {t("candidates.empty")}
        </p>
      ) : (
        <div className="review-list">
          <CandidateList list={list} busy={busy} chosen={chosen} onPick={onPick} />
        </div>
      )}
    </div>
  );
}

function Summary({ tally, onClose }: { tally: Record<Answer, number>; onClose: () => void }) {
  const t = useT();
  const parts = (["confirmed", "skipped", "ignored"] as const)
    .filter((k) => tally[k] > 0 || k === "confirmed")
    .map((k) => t(`review.${k}`, { count: tally[k] }));
  return (
    <div className="review" data-testid="review-summary">
      <p className="review-question" role="status">
        {parts.join(", ")}
      </p>
      <p className="dialog-note">{t("review.summaryNote")}</p>
      <div className="edit-actions">
        <Button className="edit-btn edit-primary" data-autofocus autoFocus onClick={onClose}>
          {t("common.close")}
        </Button>
      </div>
    </div>
  );
}
