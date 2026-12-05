import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "motion/react";
import { useActivity } from "../../data/activity";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useGame, useRefreshLibrary, useSetSetting, useSetting } from "../../data/queries";
import { COLOR_MODE_KEY, useGameColorStyle } from "../../data/theme";
import Button from "../../ui/Button";
import EmptyLibrary from "../../ui/EmptyLibrary";
import LoadError from "../../ui/LoadError";
import Skeleton from "../../ui/Skeleton";
import { useToast } from "../../ui/Toast";
import { DUR, EASE_SMOOTH } from "../../ui/motion";
import { useMorph } from "../../ui/useMorph";
import { useLibrary } from "../LibraryContext";
import { isMenuKey, keyPoint, useOpenGameMenu } from "../menu/GameMenu";
import ContinueStrip from "./ContinueStrip";
import CoverCard from "./CoverCard";
import { COVER_SIZES, GAP_X, gridLayout, MIN_COVER, PAD } from "./layout";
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

export const COVER_SIZE_KEY = "ui.cover_size";

/** Tamanho das capas: vale na hora ao arrastar e é gravado quando o arraste para. */
function useCoverSize(): [number, (n: number) => void] {
  const saved = Number(useSetting(COVER_SIZE_KEY, String(MIN_COVER)).value) || MIN_COVER;
  const { mutate } = useSetSetting();
  const [size, setSize] = useState<number | null>(null);
  // Tamanho ainda não gravado: sair da tela dentro da espera grava na hora, em vez de perder.
  const pending = useRef<number | null>(null);
  useEffect(() => {
    if (size === null || size === saved) return;
    pending.current = size;
    const id = setTimeout(() => {
      pending.current = null;
      mutate({ key: COVER_SIZE_KEY, value: String(size) });
    }, 300);
    return () => clearTimeout(id);
  }, [size, saved, mutate]);
  useEffect(
    () => () => {
      if (pending.current !== null) mutate({ key: COVER_SIZE_KEY, value: String(pending.current) });
      pending.current = null;
    },
    [mutate],
  );
  return [size ?? saved, setSize];
}

function originFromElement(el: Element | null): string | undefined {
  const area = el?.closest(".library-area");
  if (!el || !area) return undefined;
  const ar = area.getBoundingClientRect();
  const er = el.getBoundingClientRect();
  if (ar.width === 0 || ar.height === 0 || (er.width === 0 && er.height === 0)) return undefined;
  return `${Math.round(er.left - ar.left + er.width / 2)}px ${Math.round(er.top - ar.top + er.height / 2)}px`;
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
  const [coverSize, setCoverSize] = useCoverSize();
  const showContinue = !lib.state.advanced && lib.continueGames.length > 0;
  const layout = useMemo(() => gridLayout(contentWidth, coverSize), [contentWidth, coverSize]);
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
  const syncMargin = useCallback(() => {
    const next = rowsRef.current?.offsetTop ?? 0;
    setScrollMargin((prev) => (prev === next ? prev : next));
  }, []);
  useLayoutEffect(syncMargin, [syncMargin, contentWidth, showContinue, visible.length === 0]);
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

  // Seleção múltipla: Ctrl+clique marca ou desmarca, Shift+clique marca do selecionado até a capa, Esc limpa.
  const [marked, setMarked] = useState<ReadonlySet<number>>(() => new Set());
  const openMenu = useOpenGameMenu();
  const cardCtx = useRef({ selectedId, selectedIndex, visible, marked });
  cardCtx.current = { selectedId, selectedIndex, visible, marked };
  const onCardClick = useCallback(
    (id: number, e: MouseEvent) => {
      const cur = cardCtx.current;
      if (e.ctrlKey || e.metaKey) {
        setMarked((m) => {
          const n = new Set(m);
          if (n.size === 0 && cur.selectedId !== null && cur.selectedId !== id) n.add(cur.selectedId);
          if (n.has(id)) n.delete(id);
          else n.add(id);
          return n;
        });
        select(id);
      } else if (e.shiftKey && cur.selectedIndex >= 0) {
        const to = cur.visible.findIndex((g) => g.id === id);
        const [a, b] = to < cur.selectedIndex ? [to, cur.selectedIndex] : [cur.selectedIndex, to];
        setMarked(new Set(cur.visible.slice(a, b + 1).map((g) => g.id)));
      } else {
        setMarked(new Set());
        openPage(id, originFromElement(e.currentTarget.querySelector(".cover-art") ?? e.currentTarget));
      }
    },
    [select, openPage],
  );
  const onCardMenu = useCallback(
    (id: number, e: MouseEvent) => {
      e.preventDefault();
      const cur = cardCtx.current;
      // Botão direito numa capa marcada abre o menu do grupo; fora dele, desfaz a marcação.
      const group = cur.marked.has(id) ? cur.visible.filter((g) => cur.marked.has(g.id)).map((g) => g.id) : [];
      if (group.length < 2) setMarked(new Set());
      openMenu({ ids: group.length > 1 ? group : [id], x: e.clientX, y: e.clientY, opener: rowsRef.current });
    },
    [openMenu],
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
    if (isMenuKey(e)) {
      const g = visible[cur];
      const cell = g && document.getElementById(`${cellBase}-${g.id}`);
      if (!cell) return;
      e.preventDefault();
      const group = marked.has(g.id) ? visible.filter((x) => marked.has(x.id)).map((x) => x.id) : [];
      openMenu({ ids: group.length > 1 ? group : [g.id], ...keyPoint(cell), opener: rowsRef.current });
      return;
    }
    if (e.key === "Escape" && marked.size > 0) {
      e.preventDefault();
      setMarked(new Set());
      return;
    }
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
      case "PageDown":
      case "PageUp": {
        // Uma página: as linhas inteiras que cabem na área, na mesma coluna.
        const page = Math.max(1, Math.floor((scrollRef.current?.clientHeight ?? 0) / layout.rowH)) * cols;
        next = (cur < 0 ? 0 : cur) + (e.key === "PageDown" ? page : -page);
        break;
      }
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
        if (e.ctrlKey || e.metaKey) void launch(g);
        else {
          const cell = document.getElementById(`${cellBase}-${g.id}`);
          openPage(g.id, originFromElement(cell?.querySelector(".cover-art") ?? cell));
        }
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
  if (lib.loadError) {
    body = <LoadError error={lib.loadError} onRetry={lib.retryLoad} />;
  } else if (lib.isLoading || (empty && activity.refreshing)) {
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
    body = (
      <div className="grid-none">
        <p className="mono">{t("grid.noMatches")}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            lib.clearFilters();
            lib.setSearch("");
          }}
        >
          {t("grid.clearFilters")}
        </Button>
      </div>
    );
  } else {
    body = (
      <div
        ref={rowsRef}
        className="grid-rows"
        tabIndex={0}
        role="grid"
        aria-label={t("grid.label")}
        aria-activedescendant={selectedIndex >= 0 ? `${cellBase}-${selectedId}` : undefined}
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
                marked={marked.has(g.id)}
                width={layout.cardW}
                height={layout.coverH}
                top={row.start - scrollMargin}
                left={j * (layout.cardW + GAP_X)}
                morph={morph}
                onOpen={onCardClick}
                onMenu={onCardMenu}
                onPlay={launch}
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
        {/* Na Busca avançada o destaque sai: lá só importa o resultado. */}
        <AnimatePresence initial={false} onExitComplete={syncMargin}>
          {showContinue && (
            <motion.div
              key="continue"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto", transition: { duration: DUR.medium, ease: EASE_SMOOTH } }}
              exit={{ opacity: 0, height: 0, transition: { duration: DUR.exit, ease: EASE_SMOOTH } }}
              onAnimationComplete={syncMargin}
            >
              <ContinueStrip
                games={lib.continueGames}
                onPlay={launch}
                onDetails={(id) => openPage(id, originFromElement(scrollRef.current?.querySelector(".continue-strip") ?? null))}
              />
            </motion.div>
          )}
        </AnimatePresence>
        {visible.length > 0 && (
          <div className="grid-section-row">
            <h2 className="grid-section mono">{t("grid.all")}</h2>
            <label className="cover-size" title={t("grid.coverSize")}>
              <span aria-hidden className="cover-size-small" />
              <input
                type="range"
                min={COVER_SIZES.min}
                max={COVER_SIZES.max}
                step={COVER_SIZES.step}
                value={coverSize}
                aria-label={t("grid.coverSize")}
                style={{ "--fill": `${((coverSize - COVER_SIZES.min) / (COVER_SIZES.max - COVER_SIZES.min)) * 100}%` } as CSSProperties}
                onChange={(e) => setCoverSize(Number(e.target.value))}
              />
              <span aria-hidden className="cover-size-big" />
            </label>
          </div>
        )}
        {body}
      </motion.div>
    </div>
  );
}
