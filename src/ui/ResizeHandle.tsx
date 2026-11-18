import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useSetSetting, useSetting } from "../data/queries";
import "./components.css";

type Range = { key: string; def: number; min: number; max: number };

/** Largura de uma coluna lateral: a salva em `key`, ou a do arrasto em andamento; grava ao soltar. */
export function useResizableWidth({ key, def, min, max }: Range) {
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)));
  const saved = Number(useSetting(key, String(def)).value);
  const setSetting = useSetSetting();
  const [dragging, setDragging] = useState<number | null>(null);
  const start = useRef({ x: 0, w: 0 });
  const width = dragging ?? clamp(Number.isFinite(saved) ? saved : def);
  const save = (w: number) => setSetting.mutate({ key, value: String(clamp(w)) });

  return {
    width,
    min,
    max,
    dragging: dragging !== null,
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = { x: e.clientX, w: width };
      setDragging(width);
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      if (dragging === null) return;
      setDragging(clamp(start.current.w + e.clientX - start.current.x));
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
}

/** Alça entre a coluna lateral e o conteúdo: arrasta com o mouse ou muda com as setas. */
export default function ResizeHandle({ size, label }: { size: ReturnType<typeof useResizableWidth>; label: string }) {
  return (
    <div
      className="list-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={size.width}
      aria-valuemin={size.min}
      aria-valuemax={size.max}
      tabIndex={0}
      data-dragging={size.dragging}
      onPointerDown={size.onPointerDown}
      onPointerMove={size.onPointerMove}
      onPointerUp={size.onPointerUp}
      onPointerCancel={size.onPointerUp}
      onKeyDown={size.onKeyDown}
    />
  );
}
