import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../data/i18n";
import { useScreenMode } from "../data/screenMode";
import { LibraryProvider } from "../desktop/LibraryContext";
import { FocusProvider, useFocus } from "./focus/Focus";
import type { Action } from "./input/pad";
import { InputProvider } from "./input/useInput";
import { Stage } from "./Stage";
import { Filters } from "./overlays/Filters";
import { Menu } from "./overlays/Menu";
import { Search } from "./overlays/Search";
import { Edit } from "./screens/Edit";
import { GamePage } from "./screens/GamePage";
import { Home } from "./screens/Home";
import { Settings } from "./screens/Settings";
import { Friends } from "./screens/Friends";
import { Achievements } from "./screens/Achievements";
import { clearOpenRequest, useOpenRequest } from "../data/social/notices";
import { ToastProvider } from "../ui/Toast";
import { useRecoveredNotice } from "../ui/useRecoveredNotice";
import "./tv.css";
import { OverlayBlocked } from "../overlay/OverlayBlocked";

const DIRS = new Set<Action>(["up", "down", "left", "right"]);

/** Tranco curto quando não há para onde ir. */
function bump(el: HTMLElement | null) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  el?.animate?.([{ translate: "0" }, { translate: "6px" }, { translate: "-4px" }, { translate: "0" }], {
    duration: 220,
  });
}

function Tv() {
  const t = useT();
  useRecoveredNotice();
  const { exit } = useScreenMode();
  const focus = useFocus();
  const [gameId, setGameId] = useState<number | null>(null);
  const [ov, setOv] = useState<"filters" | "menu" | "search" | null>(null);
  const closeOv = useCallback(() => setOv(null), []);
  // Telas de linhas por cima: cada uma é uma camada de foco, e ao sair o foco volta a quem a abriu.
  const [settings, setSettings] = useState(false);
  const [editing, setEditing] = useState(false);
  // Amigos: tela de cima; `conv` é a conversa que abre (aviso clicado).
  const [friends, setFriends] = useState<{ conv: string | null; link?: string } | null>(null);
  // Conquistas: tela de cima; `start` é o jogo quando aberta pela página dele (aí B volta a ela).
  const [ach, setAch] = useState<{ start: number | null } | null>(null);
  const openReq = useOpenRequest();
  useEffect(() => {
    if (!openReq) return;
    opener.current = null;
    setOv(null);
    setEditing(false);
    setGameId(null);
    setSettings(false);
    setAch(null);
    const target = openReq.target;
    setFriends({
      conv: target?.kind === "conv" ? target.conv : null,
      link: target?.kind === "add" ? target.link : undefined,
    });
    clearOpenRequest();
  }, [openReq]);
  // O Início fica montado (inerte) sob a página do jogo; ao voltar, o foco volta a quem a abriu.
  const opener = useRef<HTMLElement | null>(null);
  const open = useCallback(
    (id: number) => {
      // Aberta da busca: o cartão da busca some; o foco volta ao Início.
      opener.current = ov ? null : focus.focused;
      setOv(null);
      setGameId(id);
    },
    [focus, ov],
  );
  const back = useCallback(() => {
    setEditing(false);
    setGameId(null);
  }, []);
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
      } else if (a === "menu" && !ov) setOv("menu");
      else if (a === "filters" && !ov && gameId === null && !settings && !friends && !ach) setOv("filters");
    },
    [focus, ov, gameId, settings, friends, ach],
  );

  return (
    <InputProvider onAction={onAction} onExitHold={() => void exit()}>
      <Stage>
        <main
          aria-label={t("tv.home")}
          inert={gameId !== null || settings || !!friends || !!ach}
          hidden={gameId !== null || settings || !!friends || !!ach}
        >
          <Home onOpenGame={open} onOpenAchievements={(id) => setAch({ start: id })} />
        </main>
        {gameId !== null && (
          <div className="tv-under" inert={editing || !!ach} hidden={editing || !!ach}>
            <GamePage
              key={gameId}
              id={gameId}
              onBack={back}
              onEdit={() => setEditing(true)}
              onAchievements={(id) => setAch({ start: id })}
            />
          </div>
        )}
        {gameId !== null && editing && <Edit id={gameId} onBack={() => setEditing(false)} />}
        {ach && <Achievements startGame={ach.start} onBack={() => setAch(null)} />}
        {settings && <Settings onBack={() => setSettings(false)} />}
        {friends && <Friends key={friends.link ?? friends.conv ?? ""} initialConv={friends.conv} initialLink={friends.link} onBack={() => setFriends(null)} />}
        {ov === "filters" && <Filters onClose={closeOv} />}
        {ov === "menu" && (
          <Menu
            onClose={closeOv}
            onSearch={() => setOv("search")}
            onSettings={() => {
              opener.current = null;
              setEditing(false);
              setOv(null);
              setGameId(null);
              setFriends(null);
              setAch(null);
              setSettings(true);
            }}
            onFriends={() => {
              opener.current = null;
              setEditing(false);
              setOv(null);
              setGameId(null);
              setSettings(false);
              setAch(null);
              setFriends({ conv: null });
            }}
            onAchievements={() => {
              opener.current = null;
              setEditing(false);
              setOv(null);
              setGameId(null);
              setSettings(false);
              setFriends(null);
              setAch({ start: null });
            }}
            onExit={() => void exit()}
          />
        )}
        {ov === "search" && <Search onClose={closeOv} onOpenGame={open} />}
      </Stage>
    </InputProvider>
  );
}

/** Tela cheia para controle: biblioteca compartilhada com o desktop, entrada e foco próprios. */
export default function TvApp() {
  return (
    <ToastProvider>
      <OverlayBlocked />
      <LibraryProvider>
        <FocusProvider>
          <Tv />
        </FocusProvider>
      </LibraryProvider>
    </ToastProvider>
  );
}
