import { useEffect } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useRefreshLibrary } from "../../data/queries";
import EmptyLibrary from "../../ui/EmptyLibrary";
import Skeleton from "../../ui/Skeleton";
import { useToast } from "../../ui/Toast";
import GamePage from "../game/GamePage";
import { useLibrary } from "../LibraryContext";
import GameList from "./GameList";
import "../game/game.css";

/** Modo Detalhe: lista de 180 px à esquerda e a página do jogo selecionado à direita. */
export default function DetailView() {
  const t = useT();
  const lib = useLibrary();
  const toast = useToast();
  const refresh = useRefreshLibrary();
  const { visible, select } = lib;
  const selectedId = lib.state.selectedId;

  // Sem seleção, a primeira da lista.
  useEffect(() => {
    if (selectedId === null && visible.length > 0) select(visible[0].id);
  }, [selectedId, visible, select]);

  if (lib.isLoading) return <Skeleton height={120} />;
  if (lib.games.length === 0) {
    return (
      <EmptyLibrary
        onAdd={lib.addGame}
        onRefresh={() =>
          refresh.mutate(undefined, {
            onError: (e) => toast.show(errorText(e), { tone: "error" }),
          })
        }
        refreshDisabled={refresh.isPending}
      />
    );
  }

  return (
    <div className="detail-view">
      <GameList />
      <div className="detail-page">
        {selectedId === null ? (
          <p className="detail-none mono">{t("detail.none")}</p>
        ) : (
          <GamePage id={selectedId} />
        )}
      </div>
    </div>
  );
}
