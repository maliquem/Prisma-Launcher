import { useEffect, type CSSProperties } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useGame, useRefreshLibrary, useSetting } from "../../data/queries";
import { COLOR_MODE_KEY, GameColorScope } from "../../data/theme";
import EmptyLibrary from "../../ui/EmptyLibrary";
import ResizeHandle, { useResizableWidth } from "../../ui/ResizeHandle";
import Skeleton from "../../ui/Skeleton";
import { useToast } from "../../ui/Toast";
import GamePage from "../game/GamePage";
import LibraryHeader, { SortChip } from "../LibraryHeader";
import { useLibrary } from "../LibraryContext";
import GameList from "./GameList";
import "../game/game.css";

export const LIST_WIDTH_KEY = "ui.list_width";

/**
 * Modo Detalhe: coluna à esquerda (cabeçalho, Ordem e lista; largura ajustável pela alça) e a
 * página do jogo selecionado à direita, desde o topo.
 */
export default function DetailView() {
  const t = useT();
  const lib = useLibrary();
  const toast = useToast();
  const refresh = useRefreshLibrary();
  const { visible, select } = lib;
  const selectedId = lib.state.selectedId;
  // A página remonta a cada jogo (key); este escopo guarda a cor do jogo anterior até a do
  // novo chegar, para a cor não piscar de volta à paleta da usuária durante o skeleton.
  const gameColor = useSetting(COLOR_MODE_KEY, "mine").value === "game";
  const shown = useGame(gameColor ? selectedId : null, { keepPrevious: true });
  const list = useResizableWidth({ key: LIST_WIDTH_KEY, def: 300, min: 240, max: 480 });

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
    <div className="detail-view" style={{ "--list-w": `${list.width}px` } as CSSProperties}>
      <div className="detail-side">
        <LibraryHeader side />
        <div className="detail-sort">
          <SortChip />
        </div>
        <GameList />
      </div>
      <ResizeHandle size={list} label={t("list.resize")} />
      <GameColorScope
        className="detail-page"
        palette={shown.data?.palette}
        enabled={gameColor && selectedId !== null}
      >
        {selectedId === null ? (
          <p className="detail-none mono">{t("detail.none")}</p>
        ) : (
          // Estado das seções e do lançamento é de um jogo só: remonta ao trocar.
          <GamePage key={selectedId} id={selectedId} />
        )}
      </GameColorScope>
    </div>
  );
}
