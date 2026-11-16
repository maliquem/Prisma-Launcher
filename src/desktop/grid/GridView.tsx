import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "motion/react";
import { useActivity } from "../../data/activity";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useGame, useRefreshLibrary, useSetting } from "../../data/queries";
import { COLOR_MODE_KEY, useGameColorStyle } from "../../data/theme";
import EmptyLibrary from "../../ui/EmptyLibrary";
import Skeleton from "../../ui/Skeleton";
import { useToast } from "../../ui/Toast";
import { useMorph } from "../../ui/useMorph";
import { useLibrary } from "../LibraryContext";
import ContinueStrip from "./ContinueStrip";
import CoverCard from "./CoverCard";
import { GAP_X, gridLayout, PAD } from "./layout";
import { useLaunch } from "./useLaunch";
import "./grid.css";

function useContentWidth(ref: RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () =>
      setWidth(
        Math.max(0, (el.clientWidth || el.getBoundingClientRect().width) - PAD * 2),
      );
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

function SkeletonGrid() {
  return (
    <div className="grid-skeleton" aria-hidden data-testid="grid-skeleton">
      {Array.from({ length: 12 }, (_, i) => (
        <Skeleton key={i} height={200} />
      ))}
    </div>
  );
}

export default function GridView() {
  const t = useT();
  const lib = useLibrary();
  const toast = useToast();
  const activity = useActivity();
  const launch = useLaunch();
  const refresh = useRefreshLibrary();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const rowsRef = useRef<HTMLDivElement | null>(null);
  // Só a primeira tela entra escalonada: depois do primeiro desenho com jogos, as capas novas entram sem animação.
  const stagger = useRef(true);
  const [scrollMargin, setScrollMargin] = useState(0);

  const { visible, select, openPage } = lib;
  const cellBase = useId();
  const ids = useMemo(() => visible.map((g) => g.id), [visible]);
  const morph = useMorph(ids);
  const selectedId = lib.state.selectedId;
  // Spec visual §3: no modo "cor do jogo", as cantoneiras da capa selecionada usam a cor dela.
  const gameColor = useSetting(COLOR_MODE_KEY, "mine").value === "game";
  const palette = useGame(gameColor ? selectedId : null, { keepPrevious: true }).data?.palette;
  const selectedStyle = useGameColorStyle(palette, gameColor);

  const contentWidth = useContentWidth(scrollRef);
  const layout = useMemo(() => gridLayout(contentWidth), [contentWidth]);
  const { cols } = layout;
  const rows = Math.ceil(visible.length / cols);

  const virtualizer = useVirtualizer({
    count: rows,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => layout.rowH,
    overscan: 3,
    // O destaque e o rótulo rolam junto, acima das linhas.
    scrollMargin,
  });
  useLayoutEffect(() => {
    setScrollMargin(rowsRef.current?.offsetTop ?? 0);
  });
  useEffect(() => {
    if (contentWidth > 0 && visible.length > 0) stagger.current = false;
  }, [contentWidth, visible.length]);
  // O tamanho da linha muda com a largura.
  useEffect(() => {
    virtualizer.measure();
  }, [layout.rowH, virtualizer]);

  const selectedIndex = useMemo(
    () => (selectedId === null ? -1 : visible.findIndex((g) => g.id === selectedId)),
    [visible, selectedId],
  );

  const moveTo = useCallback(
    (index: number) => {
      const i = Math.max(0, Math.min(visible.length - 1, index));
      const g = visible[i];
      if (!g) return;
      select(g.id);
      virtualizer.scrollToIndex(Math.floor(i / cols), { align: "auto" });
    },
    [visible, select, virtualizer, cols],
  );

  // Voltando da página do jogo, o foco volta para a grade, na capa selecionada.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || contentWidth === 0) return;
    restored.current = true;
    if (selectedId === null || selectedIndex < 0) return;
    rowsRef.current?.focus({ preventScroll: true });
    virtualizer.scrollToIndex(Math.floor(selectedIndex / cols), { align: "center" });
  }, [contentWidth, selectedId, selectedIndex, cols, virtualizer]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (visible.length === 0) return;
    const cur = selectedIndex;
    let next: number;
    switch (e.key) {
      case "ArrowRight":
        next = cur < 0 ? 0 : cur + 1;
        break;
      case "ArrowLeft":
        next = cur < 0 ? 0 : cur - 1;
        break;
      case "ArrowDown":
        next = cur < 0 ? 0 : cur + cols;
        // Na última linha, parcial, vai para o último jogo em vez de pular.
        if (cur >= 0 && next >= visible.length) {
          next = Math.floor(cur / cols) < rows - 1 ? visible.length - 1 : cur;
        }
        break;
      case "ArrowUp":
        next = cur < 0 ? 0 : cur - cols;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = visible.length - 1;
        break;
      case "Enter": {
        const g = visible[cur];
        if (!g) return;
        e.preventDefault();
        // Segurar a tecla não lança nem abre de novo.
        if (e.repeat) return;
        if (e.ctrlKey || e.metaKey) void launch(g.id);
        else openPage(g.id);
        return;
      }
      default:
        return;
    }
    e.preventDefault();
    moveTo(next);
  }

  function onRefresh() {
    refresh.mutate(undefined, {
      onError: (e) => toast.show(errorText(e), { tone: "error" }),
    });
  }

  const empty = lib.games.length === 0;
  let body;
  if (lib.isLoading || (empty && activity.refreshing)) {
    body = <SkeletonGrid />;
  } else if (empty) {
    body = (
      <EmptyLibrary
        onAdd={lib.addGame}
        onRefresh={onRefresh}
        refreshDisabled={refresh.isPending}
      />
    );
  } else if (visible.length === 0) {
    body = <p className="grid-none mono">{t("grid.noMatches")}</p>;
  } else {
    body = (
      <div
        ref={rowsRef}
        className="grid-rows"
        tabIndex={0}
        role="grid"
        aria-label={t("grid.label")}
        onKeyDown={onKeyDown}
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((row) => (
          // A linha só existe para a acessibilidade: as capas ficam soltas, para deslizarem ao filtrar.
          <div
            key={row.key}
            className="grid-row"
            role="row"
            aria-owns={visible
              .slice(row.index * cols, row.index * cols + cols)
              .map((g) => `${cellBase}-${g.id}`)
              .join(" ")}
          />
        ))}
        <AnimatePresence custom={morph}>
          {virtualizer.getVirtualItems().flatMap((row) =>
            visible.slice(row.index * cols, row.index * cols + cols).map((g, j) => (
              <CoverCard
                key={g.id}
                cellId={`${cellBase}-${g.id}`}
                game={g}
                selected={g.id === selectedId}
                width={layout.cardW}
                height={layout.coverH}
                top={row.start - scrollMargin}
                left={j * (layout.cardW + GAP_X)}
                morph={morph}
                onSelect={select}
                onOpen={openPage}
                colorStyle={g.id === selectedId ? selectedStyle : undefined}
                enterIndex={stagger.current ? Math.min(row.index * cols + j, 6) : null}
              />
            )),
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className="grid-view">
      {/* layoutScroll: o deslize das capas mede certo mesmo com a grade rolada. */}
      <motion.div ref={scrollRef} className="grid-scroll" layoutScroll>
        {lib.continueGame && (
          <ContinueStrip game={lib.continueGame} onPlay={launch} onDetails={openPage} />
        )}
        {visible.length > 0 && <h2 className="grid-section mono">{t("grid.all")}</h2>}
        {body}
      </motion.div>
    </div>
  );
}
