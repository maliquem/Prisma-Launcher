import { useId, useMemo, useRef, type KeyboardEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "motion/react";
import { assetUrl } from "../../data/assets";
import { formatPlaytime } from "../../data/format";
import { useT } from "../../data/i18n";
import { GameColorScope } from "../../data/theme";
import type { GameSummary } from "../../data/types";
import { initials } from "../../ui/GeneratedCover";
import { DUR, EASE_SMOOTH } from "../../ui/motion";
import { morphItem, useMorph } from "../../ui/useMorph";
import { useChromePalette, useLibrary } from "../LibraryContext";
import { isMenuKey, keyPoint, useOpenGameMenu } from "../menu/GameMenu";

type Row =
  | { kind: "header"; key: string; label: string; count: number }
  | { kind: "game"; key: string; game: GameSummary };

const ROW_H = 40;
const HEADER_H = 40;

function Icon({ game }: { game: GameSummary }) {
  const src = assetUrl(game.iconThumb);
  return src ? (
    <img className="list-icon" src={src} alt="" width={20} height={20} draggable={false} />
  ) : (
    <span className="list-icon list-initials mono" aria-hidden>
      {initials(game.name)}
    </span>
  );
}

/** Lista do modo Detalhe: INSTALADOS e NÃO INSTALADOS, virtualizada. */
export default function GameList() {
  const t = useT();
  const lib = useLibrary();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const openMenu = useOpenGameMenu();
  const markerId = useId();
  const selectedId = lib.state.selectedId;
  // Com a opção "barras coloridas", o destaque da lista usa as cores do jogo selecionado.
  const palette = useChromePalette();

  const { rows, ordered } = useMemo(() => {
    const inst = lib.visible.filter((g) => g.installed);
    const not = lib.visible.filter((g) => !g.installed);
    const rows: Row[] = [];
    if (inst.length > 0) {
      rows.push({ kind: "header", key: "h-inst", label: t("list.installed"), count: inst.length });
      for (const g of inst) rows.push({ kind: "game", key: `g-${g.id}`, game: g });
    }
    if (not.length > 0) {
      rows.push({ kind: "header", key: "h-not", label: t("list.notInstalled"), count: not.length });
      for (const g of not) rows.push({ kind: "game", key: `g-${g.id}`, game: g });
    }
    return { rows, ordered: [...inst, ...not] };
  }, [lib.visible, t]);

  const ids = useMemo(() => ordered.map((g) => g.id), [ordered]);
  const morph = useMorph(ids);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i].kind === "header" ? HEADER_H : ROW_H),
    overscan: 8,
  });

  function move(delta: number) {
    if (ordered.length === 0) return;
    const cur = ordered.findIndex((g) => g.id === selectedId);
    const next = Math.max(0, Math.min(ordered.length - 1, cur < 0 ? 0 : cur + delta));
    const g = ordered[next];
    lib.select(g.id);
    const rowIndex = rows.findIndex((r) => r.kind === "game" && r.game.id === g.id);
    if (rowIndex >= 0) virtualizer.scrollToIndex(rowIndex, { align: "auto" });
  }

  /** Quantos jogos cabem na área visível. */
  const pageSize = () => Math.max(1, Math.floor((scrollRef.current?.clientHeight ?? 0) / ROW_H));

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (isMenuKey(e)) {
      const row = scrollRef.current?.querySelector('[role="option"][aria-selected="true"]');
      if (!row || selectedId === null) return;
      e.preventDefault();
      openMenu({ ids: [selectedId], ...keyPoint(row), opener: scrollRef.current });
      return;
    }
    if (e.key === "ArrowDown") move(1);
    else if (e.key === "ArrowUp") move(-1);
    else if (e.key === "PageDown") move(pageSize());
    else if (e.key === "PageUp") move(-pageSize());
    else if (e.key === "Home") move(-ordered.length);
    else if (e.key === "End") move(ordered.length);
    else return;
    e.preventDefault();
  }

  return (
    <GameColorScope palette={palette}>
      <motion.div
        ref={scrollRef}
        layoutScroll
        className="game-list"
        role="listbox"
        tabIndex={0}
        aria-label={t("list.label")}
        onKeyDown={onKeyDown}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          <AnimatePresence custom={morph}>
          {virtualizer.getVirtualItems().map((v) => {
            const row = rows[v.index];
            // `top` em vez de transform: o deslize do motion usa o transform.
            const style = { height: v.size, top: v.start };
            if (row.kind === "header") {
              return (
                <motion.div
                  key={row.key}
                  {...morphItem(morph, row.key === "h-inst" ? -1 : -2)}
                  className="list-header mono"
                  style={style}
                >
                  <span>{row.label}</span>
                  <span>{row.count}</span>
                </motion.div>
              );
            }
            const g = row.game;
            const selected = g.id === selectedId;
            return (
              <motion.div
                key={row.key}
                {...morphItem(morph, g.id)}
                className="list-row tx-color"
                role="option"
                aria-selected={selected}
                data-selected={selected}
                data-installed={g.installed}
                style={style}
                title={g.name}
                onClick={() => lib.select(g.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openMenu({ ids: [g.id], x: e.clientX, y: e.clientY, opener: scrollRef.current });
                }}
              >
                {selected && (
                  // Desliza entre as linhas; se a linha anterior saiu da janela virtual, só aparece.
                  <motion.span
                    layoutId={`list-marker-${markerId}`}
                    className="list-marker"
                    aria-hidden
                    transition={{ duration: DUR.fast, ease: EASE_SMOOTH }}
                  />
                )}
                <Icon game={g} />
                <span className="list-name">{g.name}</span>
                <span className="list-hours mono">{formatPlaytime(g.playtimeSecs)}</span>
              </motion.div>
            );
          })}
          </AnimatePresence>
        </div>
      </motion.div>
    </GameColorScope>
  );
}
