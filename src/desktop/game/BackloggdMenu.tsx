import { backloggdMark, openBackloggdPage } from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useBackloggdGame } from "../../data/queries";
import { BACKLOGGD_STATUSES, type GameDetail } from "../../data/types";
import { useToast } from "../../ui/Toast";

/** Itens do Backloggd no menu "⋯" da página do jogo: marcar como Jogado (com o estado) e abrir a página no site. */
export default function BackloggdItems({ game, close }: { game: GameDetail; close: () => void }) {
  const t = useT();
  const toast = useToast();
  const slug = useBackloggdGame(game.id).data;

  const fail = (e: unknown) => toast.show(errorText(e), { tone: "error" });
  const mark = (id: number) => {
    close();
    backloggdMark(game.id, id)
      .then(() => toast.show(t("backloggd.marked", { status: t(`backloggd.status${id}`) })))
      .catch(fail);
  };

  return (
    <div role="group" aria-label={t("backloggd.menu")}>
      <div className="label more-group" aria-hidden>
        Backloggd
      </div>
      {BACKLOGGD_STATUSES.map((id) => (
        <button key={id} type="button" role="menuitem" className="sort-item" onClick={() => mark(id)}>
          {t(`backloggd.status${id}`)}
        </button>
      ))}
      {slug && (
        <button
          type="button"
          role="menuitem"
          className="sort-item"
          onClick={() => {
            close();
            openBackloggdPage(slug).catch(fail);
          }}
        >
          {t("backloggd.open")}
        </button>
      )}
    </div>
  );
}
