import { useCallback, useEffect, useState, type ReactNode } from "react";
import { dismissLaunchTimeout, useActivity } from "../data/activity";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { useRecoveredNotice } from "../ui/useRecoveredNotice";
import { useBackupOnClose } from "./grid/useLaunch";
import TrayEvents from "../ui/TrayEvents";
import { modalOpen } from "../ui/focusTrap";
import FindBar from "../ui/FindBar";
import { ToastProvider, useToast } from "../ui/Toast";
import DesktopStoreChoice from "./game/StorePickDialog";
import ViewSwap from "../ui/ViewSwap";
import { useCloseRequested } from "../data/window";
import { socialOpenFriends } from "../data/social/api";
import CloseDialog from "./CloseDialog";
import DetailView from "./detail/DetailView";
import GamePage from "./game/GamePage";
import type { GameSummary } from "../data/types";
import type { EditOpen } from "./edit/game/GameEditDialog";
import GridView from "./grid/GridView";
import { AnimatePresence, MotionConfig } from "motion/react";
import { LibraryProvider, useLibrary } from "./LibraryContext";
import { GameMenuProvider } from "./menu/GameMenu";
import AdvancedSearch from "./AdvancedSearch";
import StatusBar from "./StatusBar";
import LibraryHeader from "./LibraryHeader";
import TopBar, { type ShellPage } from "./TopBar";
import UpdateWatcher from "./UpdateDialog";
import { PushToTalk } from "../social/voice/usePushToTalk";
import "./shell.css";
import { OverlayBlocked } from "../overlay/OverlayBlocked";
import { lazyPage } from "../ui/lazyPage";

// Telas e diálogos raros ficam em pedaços à parte: a abertura não carrega o código deles.
const AddGameDialog = lazyPage(() => import("./edit/AddGameDialog").then((m) => m.default));
const CandidatesDialog = lazyPage(() => import("./edit/CandidatesDialog").then((m) => m.default));
const ReviewDialog = lazyPage(() => import("./ReviewDialog").then((m) => m.default));
const GameEditDialog = lazyPage(() => import("./edit/game/GameEditDialog").then((m) => m.default));
const SettingsPage = lazyPage(() => import("./settings/SettingsPage").then((m) => m.default));
const AchievementsPage = lazyPage(() => import("./achievements/AchievementsPage").then((m) => m.default));
const SessionsPage = lazyPage(() => import("./sessions/SessionsPage").then((m) => m.default));
const SavesPage = lazyPage(() => import("./saves/SavesPage").then((m) => m.default));

/**
 * Área central: o Detalhe (lista e página), a página aberta da Grade (com VOLTAR) ou a Grade.
 */
function LibraryArea() {
  const t = useT();
  const lib = useLibrary();
  const { closePage } = lib;
  const selectedId = lib.state.selectedId;
  let body;
  let header: ReactNode = <LibraryHeader />;
  let view = "grid";
  const advanced = lib.state.advanced;
  if (lib.mode === "detail" && !advanced) {
    view = "detail";
    // O cabeçalho vai para a coluna da lista; a página do jogo sobe até o topo.
    body = <DetailView />;
    header = null;
  } else if (lib.state.pageOpen && selectedId !== null) {
    body = <GamePage id={selectedId} onBack={closePage} />;
    header = null;
    view = "page";
  } else if (advanced) {
    header = <AdvancedSearch />;
    body = <GridView />;
    view = "advanced";
  } else {
    body = <GridView />;
  }
  return (
    <main
      className="library-area"
      data-mode={lib.mode}
      aria-label={t("library.area")}
    >
      <ViewSwap
        view={view}
        kind={view === "detail" ? "fade" : lib.pageSwap.kind}
        origin={lib.pageSwap.origin}
      >
        {header}
        <div className="library-body">{body}</div>
      </ViewSwap>
    </main>
  );
}

function isTyping(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.isContentEditable ||
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT"
  );
}

interface DialogState {
  edit: number | null;
  /** Aba ou painel em que a edição abre (menu de botão direito). */
  editOpen?: EditOpen;
  candidates: number | null;
  add: boolean;
  /** Análise manual: os jogos do momento em que ela abriu. */
  review: GameSummary[] | null;
}

/** Os diálogos da Task 9; ficam por cima de tudo e se empilham (candidatos sobre a edição). */
function Dialogs({
  state,
  setState,
}: {
  state: DialogState;
  setState: (f: (s: DialogState) => DialogState) => void;
}) {
  const { select } = useLibrary();
  return (
    <>
      <AnimatePresence>
      {state.edit !== null && (
        <GameEditDialog
          key={state.edit}
          id={state.edit}
          open={state.editOpen}
          onClose={() => setState((s) => ({ ...s, edit: null, editOpen: undefined }))}
        />
      )}
      </AnimatePresence>
      <AnimatePresence>
      {state.candidates !== null && (
        <CandidatesDialog
          key={state.candidates}
          id={state.candidates}
          onClose={() => setState((s) => ({ ...s, candidates: null }))}
        />
      )}
      </AnimatePresence>
      <AnimatePresence>
      {state.review !== null && (
        <ReviewDialog games={state.review} onClose={() => setState((s) => ({ ...s, review: null }))} />
      )}
      </AnimatePresence>
      <AnimatePresence>
      {state.add && (
        <AddGameDialog
          onClose={() => setState((s) => ({ ...s, add: false }))}
          onAdded={(id) => {
            select(id);
            // Busca o jogo pelo nome nos provedores e deixa a usuária escolher o melhor.
            setState((s) => ({ ...s, candidates: id }));
          }}
        />
      )}
      </AnimatePresence>
    </>
  );
}

function ShellInner({
  page,
  onPage,
  achGame,
  achItem,
  sesGame,
  savesGame,
  settingsSub,
  onEmulators,
}: {
  page: ShellPage;
  onPage: (p: ShellPage) => void;
  achGame: number | null;
  achItem: string | null;
  sesGame: number | null;
  savesGame: number | null;
  settingsSub: "emulators" | null;
  onEmulators: () => void;
}) {
  const t = useT();
  const lib = useLibrary();
  const toast = useToast();
  useBackupOnClose();
  const activity = useActivity();
  useRecoveredNotice();
  const { searchRef, openSettings, editGame } = lib;
  const selectedId = page === "library" ? lib.state.selectedId : null;
  const [finding, setFinding] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "f") {
        // Barra sempre a busca embutida do WebView2: Ctrl+F é a busca da biblioteca e Ctrl+Shift+F a
        // barra de procurar na página. As Configurações tratam o Ctrl+F delas antes (defaultPrevented).
        if (e.defaultPrevented) return;
        e.preventDefault();
        if (modalOpen()) return;
        if (e.shiftKey) setFinding(true);
        else {
          searchRef.current?.focus();
          searchRef.current?.select();
        }
      } else if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (isTyping(e.target)) return;
        // Com um diálogo aberto, o foco não sai dele para a busca atrás.
        const target = e.target instanceof HTMLElement ? e.target : null;
        if (target?.closest('[role="dialog"]') || modalOpen()) return;
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (e.key === "," && e.ctrlKey) {
        // Com um diálogo aberto, o atalho não abre outra tela por baixo (guia 1.7.10).
        if (modalOpen()) return;
        e.preventDefault();
        openSettings();
      } else if (e.key === "F3" && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        // Editar o jogo selecionado, o atalho que o menu de botão direito mostra.
        if (selectedId === null || isTyping(e.target) || modalOpen()) return;
        e.preventDefault();
        editGame(selectedId);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchRef, openSettings, editGame, selectedId]);

  // Lançamento que passou do tempo sem o processo aparecer: avisa e limpa.
  const timedOut = activity.launchTimedOut;
  const games = lib.games;
  useEffect(() => {
    for (const id of timedOut) {
      const name = games.find((g) => g.id === id)?.name ?? "";
      toast.show(t("activity.launchTimedOut", { name }), { tone: "error" });
      dismissLaunchTimeout(id);
    }
  }, [timedOut, games, toast, t]);

  return (
    <div className="shell" data-mode={lib.mode}>
      <TopBar
        page={page}
        onPage={onPage}
        onOpenFriends={() =>
          void socialOpenFriends(null).catch((e: unknown) => toast.show(errorText(e, t), { tone: "error" }))
        }
      />
      <div className="shell-body">
        <ViewSwap view={page}>
          {page === "settings" ? (
            <main className="library-area" aria-label={t("settings.title")}>
              <SettingsPage initialSub={settingsSub} onBack={() => onPage("library")} />
            </main>
          ) : page === "achievements" ? (
            <main className="library-area" aria-label={t("nav.achievements")}>
              <AchievementsPage
                key={achGame ?? "none"}
                initialId={achGame}
                initialItem={achItem}
                onOpenPage={(id) => {
                  onPage("library");
                  lib.openPage(id);
                }}
              />
            </main>
          ) : page === "sessions" ? (
            <main className="library-area" aria-label={t("nav.sessions")}>
              <SessionsPage key={sesGame ?? "none"} initialId={sesGame} />
            </main>
          ) : page === "saves" ? (
            <main className="library-area" aria-label={t("nav.saves")}>
              <SavesPage key={savesGame ?? "none"} initialId={savesGame} onEmulators={onEmulators} />
            </main>
          ) : (
            <LibraryArea />
          )}
        </ViewSwap>
      </div>
      <StatusBar />
      <TrayEvents onSettings={openSettings} />
      <AnimatePresence>{finding && <FindBar onClose={() => setFinding(false)} />}</AnimatePresence>
    </div>
  );
}

export default function Shell({
  onOpenSettings,
  onAddGame,
  onEditGame,
}: {
  onOpenSettings?: () => void;
  onAddGame?: () => void;
  onEditGame?: (id: number, open?: EditOpen) => void;
}) {
  const [dialogs, setDialogs] = useState<DialogState>({
    edit: null,
    candidates: null,
    add: false,
    review: null,
  });
  const [page, setPage] = useState<ShellPage>("library");
  /** Jogo que a aba Conquistas abre escolhido (vindo do menu do jogo); trocar de aba pela barra o limpa. */
  const [achGame, setAchGame] = useState<number | null>(null);
  const [achItem, setAchItem] = useState<string | null>(null);
  /** O mesmo para a aba Sessões. */
  const [sesGame, setSesGame] = useState<number | null>(null);
  const [savesGame, setSavesGame] = useState<number | null>(null);
  /** Configurações abertas direto em Emuladores (pela aba Saves). */
  const [settingsSub, setSettingsSub] = useState<"emulators" | null>(null);
  const goPage = useCallback((p: ShellPage) => {
    setSettingsSub(null);
    setAchGame(null);
    setAchItem(null);
    setSesGame(null);
    setSavesGame(null);
    setPage(p);
  }, []);
  const openAchievements = useCallback((id: number, apiName?: string) => {
    setAchGame(id);
    setAchItem(apiName ?? null);
    setPage("achievements");
  }, []);
  const openSessions = useCallback((id: number) => {
    setSesGame(id);
    setPage("sessions");
  }, []);
  const openSaves = useCallback((id: number) => {
    setSavesGame(id);
    setPage("saves");
  }, []);
  /** O X pediu a pergunta "fechar ou ir para a bandeja". */
  const [closeAsk, setCloseAsk] = useState(false);
  useCloseRequested(useCallback(() => setCloseAsk(true), []));
  const openSettings = useCallback(() => {
    setPage("settings");
    onOpenSettings?.();
  }, [onOpenSettings]);
  const editGame = useCallback(
    (id: number, open?: EditOpen) => {
      setDialogs((s) => ({ ...s, edit: id, editOpen: open }));
      onEditGame?.(id, open);
    },
    [onEditGame],
  );
  const addGame = useCallback(() => {
    setDialogs((s) => ({ ...s, add: true }));
    onAddGame?.();
  }, [onAddGame]);
  const chooseMetadata = useCallback(
    (id: number) => setDialogs((s) => ({ ...s, candidates: id })),
    [],
  );
  const reviewMetadata = useCallback(
    (games: GameSummary[]) => setDialogs((s) => ({ ...s, review: games })),
    [],
  );
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <OverlayBlocked />
        <LibraryProvider
          onOpenSettings={openSettings}
          onOpenAchievements={openAchievements}
          onOpenSessions={openSessions}
          onOpenSaves={openSaves}
          onAddGame={addGame}
          onEditGame={editGame}
          onChooseMetadata={chooseMetadata}
          onReviewMetadata={reviewMetadata}

        >
          <DesktopStoreChoice>
            <GameMenuProvider>
              <ShellInner
                page={page}
                onPage={goPage}
                achGame={achGame}
                achItem={achItem}
                sesGame={sesGame}
                savesGame={savesGame}
                settingsSub={settingsSub}
                onEmulators={() => {
                  setSettingsSub("emulators");
                  setPage("settings");
                }}
              />
            </GameMenuProvider>
          </DesktopStoreChoice>
          <PushToTalk />
          <Dialogs state={dialogs} setState={setDialogs} />
          <UpdateWatcher />
          <AnimatePresence>{closeAsk && <CloseDialog onClose={() => setCloseAsk(false)} />}</AnimatePresence>
        </LibraryProvider>
      </ToastProvider>
    </MotionConfig>
  );
}
