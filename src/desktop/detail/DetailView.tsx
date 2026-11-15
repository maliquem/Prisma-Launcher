import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useGame, useRefreshLibrary, useSetSetting, useSetting } from "../../data/queries";
import { COLOR_MODE_KEY, GameColorScope } from "../../data/theme";
import EmptyLibrary from "../../ui/EmptyLibrary";
import Skeleton from "../../ui/Skeleton";
import { useToast } from "../../ui/Toast";
import GamePage from "../game/GamePage";
import LibraryHeader, { SortChip } from "../LibraryHeader";
import { useLibrary } from "../LibraryContext";
import GameList from "./GameList";
import "../game/game.css";

export const LIST_WIDTH_KEY = "ui.list_width";
const LIST_MIN = 240;
const LIST_MAX = 480;
const clampWidth = (w: number) => Math.round(Math.min(LIST_MAX, Math.max(LIST_MIN, w)));

/** Largura da lista: a salva, ou a do arrasto em andamento; grava ao soltar. */
function useListWidth() {
  const saved = Number(useSetting(LIST_WIDTH_KEY, "300").value);
  const setSetting = useSetSetting();
  const [dragging, setDragging] = useState<number | null>(null);
  const start = useRef({ x: 0, w: 0 });
  const width = dragging ?? clampWidth(Number.isFinite(saved) ? saved : 300);
  const save = (w: number) => setSetting.mutate({ key: LIST_WIDTH_KEY, value: String(clampWidth(w)) });

  const handle = {
    width,
    dragging: dragging !== null,
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = { x: e.clientX, w: width };
      setDragging(width);
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      if (dragging === null) return;
      setDragging(clampWidth(start.current.w + e.clientX - start.current.x));
    },
    onPointerUp() {
      if (dragging === null) return;
      save(dragging);
      setDragging(null);
    },
    onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
      const step = e.key === "ArrowRight" ? 16 : e.key === "ArrowLeft" ? -16 : 0;
      if (!step) return;
      e.preventDefault();
      save(width + step);
    },
  };
  return handle;
}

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
  const list = useListWidth();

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
      <div
        className="list-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label={t("list.resize")}
        aria-valuenow={list.width}
        aria-valuemin={LIST_MIN}
        aria-valuemax={LIST_MAX}
        tabIndex={0}
        data-dragging={list.dragging}
        onPointerDown={list.onPointerDown}
        onPointerMove={list.onPointerMove}
        onPointerUp={list.onPointerUp}
        onPointerCancel={list.onPointerUp}
        onKeyDown={list.onKeyDown}
      />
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
