import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../data/i18n";
import { useScreenMode } from "../data/screenMode";
import { LibraryProvider } from "../desktop/LibraryContext";
import { FocusProvider, useFocus } from "./focus/Focus";
import { FocusRing } from "./focus/FocusRing";
import type { Action } from "./input/pad";
import { InputProvider } from "./input/useInput";
import { Stage } from "./Stage";
import { GamePage } from "./screens/GamePage";
import { Home } from "./screens/Home";
import { ToastProvider } from "../ui/Toast";
import "./tv.css";

const DIRS = new Set<Action>(["up", "down", "left", "right"]);

/** Tranco curto quando não há para onde ir. */
function bump(el: HTMLElement | null) {
  el?.animate?.([{ translate: "0" }, { translate: "6px" }, { translate: "-4px" }, { translate: "0" }], {
    duration: 220,
  });
}

function Tv() {
  const t = useT();
  const { exit } = useScreenMode();
  const focus = useFocus();
  const [gameId, setGameId] = useState<number | null>(null);
  // O Início fica montado (inerte) sob a página do jogo; ao voltar, o foco volta a quem a abriu.
  const opener = useRef<HTMLElement | null>(null);
  const open = useCallback(
    (id: number) => {
      opener.current = focus.focused;
      setGameId(id);
    },
    [focus],
  );
  const back = useCallback(() => setGameId(null), []);
  useEffect(() => {
    if (gameId !== null) return;
    const el = opener.current;
    opener.current = null;
    if (el?.isConnected) focus.setFocus(el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId]);

  // Ordem (ledger): handler do elemento em foco, depois direções no foco, depois a tela do topo.
  const onAction = useCallback(
    (a: Action) => {
      if (focus.act(a)) return;
      if (DIRS.has(a)) {
        if (!focus.move(a as "up" | "down" | "left" | "right")) bump(focus.focused);
      }
    },
    [focus],
  );

  return (
    <InputProvider onAction={onAction} onExitHold={() => void exit()}>
      <Stage>
        <main aria-label={t("tv.home")} inert={gameId !== null} hidden={gameId !== null}>
          <Home onOpenGame={open} />
        </main>
        {gameId !== null && (
          // shortcut: editar entra na Task 10; até lá o botão só volta ao Início.
          <GamePage key={gameId} id={gameId} onBack={back} onEdit={back} />
        )}
        <FocusRing />
      </Stage>
    </InputProvider>
  );
}

/** Tela cheia para controle: biblioteca compartilhada com o desktop, entrada e foco próprios. */
export default function TvApp() {
  return (
    <ToastProvider>
      <LibraryProvider>
        <FocusProvider>
          <Tv />
        </FocusProvider>
      </LibraryProvider>
    </ToastProvider>
  );
}
