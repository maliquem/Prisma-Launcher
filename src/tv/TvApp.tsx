import { useCallback, useEffect, useRef, useState } from "react";
import { MotionConfig } from "motion/react";
import { prismaPadBase } from "../data/api";
import { useT } from "../data/i18n";
import { useSetting } from "../data/queries";
import { useScreenMode } from "../data/screenMode";
import { LibraryProvider } from "../desktop/LibraryContext";
import { useBackupOnClose } from "../desktop/grid/useLaunch";
import TrayEvents from "../ui/TrayEvents";
import { FocusProvider, useFocus } from "./focus/Focus";
import { GLYPHS_KEY } from "./glyphs";
import type { Action } from "./input/pad";
import { InputProvider } from "./input/useInput";
import { tvSound, useTvSounds } from "./sounds";
import { TV_PAD_MANUAL_EVENT } from "./ui/Rows";
import { Stage } from "./Stage";
import { Filters } from "./overlays/Filters";
import { GameMenu } from "./overlays/GameMenu";
import { Menu } from "./overlays/Menu";
import { Search } from "./overlays/Search";
import { TvStoreChoice } from "./overlays/StorePick";
import { Edit } from "./screens/Edit";
import { GamePage } from "./screens/GamePage";
import { Home, stepSection, type Section } from "./screens/Home";
import { AddManualOverlay, Settings } from "./screens/Settings";
import { Achievements } from "./screens/Achievements";
import { EmuSavesOverlay, Saves } from "./screens/Saves";
import { Sessions } from "./screens/Sessions";
import type { SaveEmulator } from "../data/saves";
import { clearOpenRequest, useOpenRequest } from "../data/social/notices";
import { ToastProvider } from "../ui/Toast";
import { useRecoveredNotice } from "../ui/useRecoveredNotice";
import "./tv.css";
import { OverlayBlocked } from "../overlay/OverlayBlocked";
import { lazyPage } from "../ui/lazyPage";

// Amigos num pedaço à parte: a abertura não carrega o código dele (as outras telas de cima
// também são importadas pelo Início ou pela página do jogo, separar não tiraria nada).
const Friends = lazyPage(() => import("./screens/Friends").then((m) => m.Friends));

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
  useBackupOnClose();
  const { exit } = useScreenMode();
  const focus = useFocus();
  const glyphs = useSetting(GLYPHS_KEY, "auto").value;
  const [gameId, setGameId] = useState<number | null>(null);
  const [ov, setOv] = useState<"filters" | "menu" | "search" | "game" | null>(null);
  // Jogo da gaveta do Select.
  const [menuGame, setMenuGame] = useState<number | null>(null);
  const closeOv = useCallback(() => setOv(null), []);
  // Telas de linhas por cima: cada uma é uma camada de foco, e ao sair o foco volta a quem a abriu.
  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  // Amigos: tela de cima; `conv` é a conversa que abre (aviso clicado).
  // Amigos é a aba "friends": a tela de cima; `conv` é a conversa que abre (aviso clicado).
  const [section, setSection] = useState<Section>("home");
  // `n` sobe a cada pedido: o mesmo aviso clicado de novo remonta e volta à conversa.
  const [friendsReq, setFriendsReq] = useState<{ conv: string | null; link?: string; n: number }>({ conv: null, n: 0 });
  const friends = section === "friends";
  // B nos Amigos volta à seção de onde veio.
  const before = useRef<Section>("home");
  const goSection = useCallback((s: Section) => {
    setSection((cur) => {
      if (s === "friends" && cur !== "friends") before.current = cur;
      return s;
    });
  }, []);
  const openFriends = useCallback(
    (conv: string | null, link?: string) => {
      setFriendsReq((r) => ({ conv, link, n: r.n + 1 }));
      goSection("friends");
    },
    [goSection],
  );
  // Conquistas: tela de cima; `start` é o jogo quando aberta pela página dele (aí B volta a ela).
  const [ach, setAch] = useState<{ start: number | null } | null>(null);
  // Sessões abertas pela página do jogo (B volta a ela); sem jogo aberto, são a aba do Início.
  const [sessions, setSessions] = useState<number | null>(null);
  // Saves de um jogo, abertos pela página dele ou pela aba Saves do Início (B volta a quem abriu).
  const [saves, setSaves] = useState<{ id: number; name: string } | null>(null);
  // Configuração de um emulador aberta pela aba Saves do Início (tela cheia acima do Início).
  const [emuCfg, setEmuCfg] = useState<SaveEmulator | null>(null);
  const openReq = useOpenRequest();
  useEffect(() => {
    if (!openReq) return;
    opener.current = null;
    setOv(null);
    setEditing(false);
    setGameId(null);
    setSettings(false);
    setAdding(false);
    setAch(null);
    setSessions(null);
    setSaves(null);
    setEmuCfg(null);
    const target = openReq.target;
    openFriends(
      target?.kind === "conv" ? target.conv : target?.kind === "files" ? "files" : null,
      target?.kind === "add" ? target.link : undefined,
    );
    clearOpenRequest();
  }, [openReq, openFriends]);
  // O Início fica montado (inerte) sob a página do jogo; ao voltar, o foco volta a quem a abriu.
  const opener = useRef<HTMLElement | null>(null);
  // Fecha tudo o que está por cima do Início (menu, jogo, edição, telas de linhas).
  const clearTop = useCallback(() => {
    opener.current = null;
    setEditing(false);
    setOv(null);
    setGameId(null);
    setSettings(false);
    setAdding(false);
    setAch(null);
    setSessions(null);
    setSaves(null);
    setEmuCfg(null);
    if (friends) setSection(before.current);
  }, [friends]);
  const open = useCallback(
    (id: number, from?: HTMLElement | null) => {
      // Aberta da busca: o cartão da busca some; o foco volta ao Início. Por cima de
      // Configurações, Conquistas ou Amigos, essas telas fecham para o jogo aparecer.
      opener.current = from !== undefined ? from : ov ? null : focus.focused;
      setOv(null);
      setEditing(false);
      setSettings(false);
      setAdding(false);
      setAch(null);
      setSessions(null);
      setSaves(null);
      setEmuCfg(null);
      if (friends) setSection(before.current);
      setGameId(id);
    },
    [focus, ov, friends],
  );
  // Quem tinha o foco ao abrir a gaveta: Editar aberto dela volta a ele.
  const menuFrom = useRef<HTMLElement | null>(null);
  const back = useCallback(() => {
    setEditing(false);
    setSessions(null);
    setSaves(null);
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
      // Edição ainda sem foco dentro dela: B não pode cair na página do jogo atrás e fechar as duas.
      if (a === "back" && editing && !ov && !document.querySelector("[data-tv-edit]")?.contains(focus.focused)) {
        setEditing(false);
        return;
      }
      if (focus.act(a)) return;
      if (DIRS.has(a)) {
        if (!focus.move(a as "up" | "down" | "left" | "right")) bump(focus.focused);
      } else if (a === "back" && !ov && (editing || gameId !== null)) {
        // A tela ainda carrega (ou falhou) e não tem foco: B sai mesmo assim (guia 1.7.6).
        tvSound("back");
        back();
      } else if (a === "menu" && !ov && !document.querySelector(".tv-kb")) setOv("menu");
      else if (a === "filters" && !ov && gameId === null && !settings && !adding && !friends && !ach && !emuCfg) setOv("filters");
      else if (a === "view" && !ov) {
        // Gaveta do Select: o jogo do cartão em foco (Início, Conquistas) ou o da página aberta.
        const card = focus.focused?.closest<HTMLElement>("[data-g]");
        const id = card ? Number(card.dataset.g) : gameId !== null && !editing && !ach && sessions === null && !saves ? gameId : null;
        if (id === null) return;
        menuFrom.current = focus.focused;
        setMenuGame(id);
        setOv("game");
      }
    },
    [focus, ov, gameId, settings, adding, friends, ach, sessions, saves, emuCfg, editing, back],
  );

  return (
    <InputProvider onAction={onAction} onExitHold={() => void exit()} glyphs={glyphs}>
      <Stage>
        <TvStoreChoice>
        <TrayEvents
          onSettings={() => {
            clearTop();
            setSettings(true);
          }}
        />
        <main
          aria-label={t("tv.home")}
          inert={gameId !== null || settings || adding || friends || !!ach || saves !== null || !!emuCfg}
          hidden={gameId !== null || settings || adding || friends || !!ach || saves !== null || !!emuCfg}
        >
          <Home
            onOpenGame={open}
            onOpenAchievements={(id) => setAch({ start: id })}
            onOpenSaves={setSaves}
            onOpenEmu={setEmuCfg}
            section={section}
            onSection={goSection}
          />
        </main>
        {gameId !== null && (
          <div
            className="tv-under"
            inert={editing || !!ach || sessions !== null || saves !== null}
            hidden={editing || !!ach || sessions !== null || saves !== null}
          >
            <GamePage
              key={gameId}
              id={gameId}
              onBack={back}
              onEdit={() => setEditing(true)}
              onAchievements={(id) => setAch({ start: id })}
              onSessions={setSessions}
              onSaves={setSaves}
            />
          </div>
        )}
        {gameId !== null && editing && <Edit id={gameId} onBack={() => setEditing(false)} />}
        {ach && <Achievements startGame={ach.start} onBack={() => setAch(null)} />}
        {sessions !== null && <Sessions startGame={sessions} onBack={() => setSessions(null)} />}
        {saves && <Saves game={saves} onBack={() => setSaves(null)} />}
        {emuCfg && <EmuSavesOverlay emu={emuCfg} onClose={() => setEmuCfg(null)} />}
        {settings && <Settings onBack={() => setSettings(false)} />}
        {adding && <AddManualOverlay onClose={() => setAdding(false)} />}
        {friends && (
          <Friends
            key={friendsReq.n}
            initialConv={friendsReq.conv}
            initialLink={friendsReq.link}
            onBack={() => setSection(before.current)}
            onSection={(d) => goSection(stepSection("friends", d))}
          />
        )}
        {ov === "filters" && <Filters onClose={closeOv} />}
        {ov === "menu" && (
          <Menu
            onClose={closeOv}
            onSearch={() => setOv("search")}
            onLibrary={() => {
              clearTop();
              setSection("library");
            }}
            onAddGame={() => {
              clearTop();
              setAdding(true);
            }}
            onSettings={() => {
              clearTop();
              setSettings(true);
            }}
            onFriends={() => {
              clearTop();
              openFriends(null);
            }}
            onAchievements={() => {
              clearTop();
              setAch({ start: null });
            }}
            onExit={() => void exit()}
          />
        )}
        {ov === "search" && <Search onClose={closeOv} onOpenGame={open} />}
        {ov === "game" && menuGame !== null && (
          <GameMenu
            gameId={menuGame}
            onClose={closeOv}
            onEdit={(id) => {
              if (gameId !== id) open(id, menuFrom.current);
              else setOv(null);
              setEditing(true);
            }}
            onAchievements={(id) => {
              setOv(null);
              setAch({ start: id });
            }}
            onRemoving={(ids) => {
              if (gameId !== null && ids.includes(gameId)) back();
            }}
          />
        )}
        </TvStoreChoice>
      </Stage>
    </InputProvider>
  );
}

/** A cada quanto a tela cheia em foco confere o perfil do controle no Prisma. */
const PAD_BASE_MS = 500;

/**
 * No Prisma, o launcher usa o perfil Desktop, que manda o controle também como teclado e mouse
 * (setas, Enter, Esc): a tela cheia contaria cada botão duas vezes. Enquanto ela está aberta, o
 * controle fica no perfil Base, e o de antes volta ao sair. O Prisma escolhe o perfil de novo a
 * cada troca de foco ou de tela cheia, por isso o Base é conferido enquanto a janela tem o foco.
 */
function usePadBase() {
  useEffect(() => {
    // Troca manual de perfil (`pad_profile`) ou mapeamento (`pad_map`) durante a sessão da TV:
    // o loop não volta a impor o perfil Base nem desfaz a escolha ao sair.
    let manual = false;
    const hold = () => {
      if (!manual && document.hasFocus()) void prismaPadBase(true).catch(() => {});
    };
    const onManual = () => {
      manual = true;
      clearInterval(timer);
    };
    hold();
    const timer = setInterval(hold, PAD_BASE_MS);
    window.addEventListener(TV_PAD_MANUAL_EVENT, onManual);
    return () => {
      clearInterval(timer);
      window.removeEventListener(TV_PAD_MANUAL_EVENT, onManual);
      // Sempre libera o hold no Rust (`user_override` evita sobrescrever escolha manual e limpa o estado para a próxima sessão).
      void prismaPadBase(false).catch(() => {});
    };
  }, []);
}

const playError = () => tvSound("error");

/** Tela cheia para controle: biblioteca compartilhada com o desktop, entrada e foco próprios. */
export default function TvApp() {
  usePadBase();
  useTvSounds();
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider onError={playError}>
        <OverlayBlocked />
        <LibraryProvider>
          <FocusProvider>
            <Tv />
          </FocusProvider>
        </LibraryProvider>
      </ToastProvider>
    </MotionConfig>
  );
}
