import { useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useRaSetGame } from "../../data/queries";
import type { RaMatch } from "../../data/types";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import RaPicker from "./RaPicker";

/** Quanto tempo a busca ao abrir a página espera antes de repetir para o mesmo jogo. */
export const RA_REFRESH_MS = 10 * 60_000;
const lastRefresh = new Map<number, number>();

/** Ao abrir a página de um jogo achado no RA, busca o progresso de novo (no máximo a cada 10 min). */
export function useRaPageRefresh(id: number, matched: boolean) {
  useEffect(() => {
    if (!matched) return;
    const now = Date.now();
    if (now - (lastRefresh.get(id) ?? 0) < RA_REFRESH_MS) return;
    lastRefresh.set(id, now);
    void api.refreshAchievements(id).catch(() => {});
  }, [id, matched]);
}

/** Escolher o jogo no seletor e gravar; o diálogo fecha ao escolher. */
export function useRaPick(id: number) {
  const t = useT();
  const toast = useToast();
  const set = useRaSetGame();
  const [open, setOpen] = useState(false);
  const dialog = (
    <AnimatePresence>
      {open && (
        <RaPicker
          id={id}
          onClose={() => setOpen(false)}
          onPick={(raId) => {
            setOpen(false);
            set.mutate({ id, raId }, { onError: (e) => toast.show(errorText(e, t), { tone: "error" }) });
          }}
        />
      )}
    </AnimatePresence>
  );
  return {
    dialog,
    busy: set.isPending,
    openPicker: () => setOpen(true),
  };
}

const VIA = { title: "ra.via.title", hash: "ra.via.hash", manual: "ra.via.manual", mark: "ra.via.mark" } as const;

/** Linha sob o título das conquistas: de onde vieram e o jeito de trocar o jogo. */
export function RaOrigin({ id, match }: { id: number; match: RaMatch }) {
  const t = useT();
  const pick = useRaPick(id);
  if (match.state !== "matched" || !match.game) return null;
  // O diálogo fica fora do <p>: ele tem lista e botões, que não podem morar dentro de um parágrafo.
  return (
    <>
      <p className="ra-origin">
        <span className="mono">
          {t("ra.origin")} · {match.method ? t(VIA[match.method]) : ""}
        </span>
        <span className="ra-origin-game">{match.game.title}</span>
        <button type="button" className="ach-all mono" disabled={pick.busy} onClick={pick.openPicker}>
          {t("ra.change")}
        </button>
      </p>
      {pick.dialog}
    </>
  );
}

/** No lugar do painel: o jogo é de emulador/recomp mas o RA não deu um jogo certo (ambíguo ou nenhum). */
export function RaChoose({ id, match }: { id: number; match: RaMatch }) {
  const t = useT();
  const pick = useRaPick(id);
  const ambiguous = match.state === "ambiguous";
  return (
    <div className="ra-choose" data-testid="ra-choose">
      <p className="ra-state">{ambiguous ? t("ra.ambiguous") : t("ra.notFound")}</p>
      <Button variant="outline" className="edit-btn" disabled={pick.busy} onClick={pick.openPicker}>
        {t("ra.choose")}
      </Button>
      {pick.dialog}
    </div>
  );
}

/** Estado "sem conquistas" escolhido por ela: nada a mostrar na página (a edição desfaz). */
export const raWantsPanel = (m: RaMatch | undefined) =>
  !!m && (m.state === "ambiguous" || m.state === "none");
