import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as api from "../data/api";
import { assetUrl } from "../data/assets";
import { errorText } from "../data/errors";
import { listenOverlayCoreEvents, listenSessionChanged } from "../data/events";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import {
  markOnce,
  OVERLAY_STEAM_BANNER_KEY,
  overlayBrowserClose,
  overlayClose,
  overlayEverywhere,
  useOverlayEvents,
  useOverlayPad,
  useOverlayStick,
  type OverlayOpen,
} from "../data/overlay";
import { useAchievements, useGame, usePrisma, usePrismaOptions, useSetting } from "../data/queries";
import { useAppearance } from "../data/settings";
import { useSocial } from "../data/social/useSocial";
import { pushNotice } from "../data/social/notices";
import { noticeFor } from "../social/notify/rules";
import { NotificationCenter } from "../social/notify/NotificationCenter";
import { PushToTalk } from "../social/voice/usePushToTalk";
import { FilteredAchievements } from "../desktop/game/AchievementsList";
import CapturesSection from "../desktop/game/CapturesSection";
import FriendsPage from "../desktop/friends/FriendsPage";
import { glyphKind, GLYPHS_KEY } from "../tv/glyphs";
import { PadKindProvider } from "../tv/input/useInput";
import type { Action } from "../tv/input/pad";
import { Glyph } from "../tv/ui/Glyph";
import Button from "../ui/Button";
import { ControllersHud } from "../ui/ControllersHud";
import { ToastProvider, useToast } from "../ui/Toast";
import { BrowserPanel } from "./BrowserPanel";
import { HomePanel } from "./HomePanel";
import { adjustable, focusables, nextFocus, nudge, overlayMenu, tabsFor, wrapTab, type Tab } from "./nav";
import { PrismaPanel } from "./PrismaPanel";
import { useOverlayInput } from "./useOverlayInput";
import "../desktop/game/game.css";
import "../tv/tv.css";
import "./overlay.css";

/** Fechar anima por este tempo antes de a janela sumir. */
export const CLOSE_MS = 180;

const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });

/**
 * Relê ao abrir o que pode ter mudado: a janela não ouve o `core-event`. A lista de jogos fica de fora (é a
 * biblioteca inteira, no meio do jogo); as abas que montam depois releem sozinhas.
 */
export function refreshOnOpen(qc: QueryClient, gameId: number) {
  for (const queryKey of [
    keys.game(gameId),
    keys.achievements(gameId),
    keys.prisma,
    keys.prismaOptions,
    keys.social.all,
    // Idioma, tema e glifos mudados no launcher: as configurações ficam guardadas sem vencer.
    ["setting"],
  ])
    void qc.invalidateQueries({ queryKey });
}

/** Raiz da janela "overlay": por cima do jogo, aberta pelo toque no Guia ou `Shift+Tab`. */
export function OverlayWindow() {
  useEffect(() => document.documentElement.classList.add("hud-window"), []);
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        {/* Amigos, Conquistas e Capturas animam pelo motion/react: o reduced motion vale para elas também. */}
        <MotionConfig reducedMotion="user">
          <Shell />
        </MotionConfig>
      </ToastProvider>
    </QueryClientProvider>
  );
}

function useStageScale() {
  const calc = () => Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
  const [k, setK] = useState(calc);
  useEffect(() => {
    const on = () => setK(calc());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return k;
}

function Shell() {
  useAppearance();
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  useSocial((ev) => {
    if (ev.type === "streamRequest" || ev.type === "streamRequestReply") {
      const n = noticeFor(
        ev,
        { settings: undefined, names: {}, groups: {}, me: null, openConv: null, focused: true, wasOnline: () => true },
        t,
      );
      if (n) pushNotice(n);
    }
  });
  const [cur, setCur] = useState<OverlayOpen | null>(null);
  const [stamp, setStamp] = useState(0);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("home");
  const [dx, setDx] = useState(40);
  const [recSince, setRecSince] = useState<number | null>(null);
  const [replayFlash, setReplayFlash] = useState(0);
  const [banner, setBanner] = useState(false);
  const closing = useRef(false);
  const stage = useRef<HTMLDivElement>(null);
  const foc = useRef<HTMLElement | null>(null);
  const stick = useRef(false);
  const k = useStageScale();

  const prisma = usePrisma().data;
  const prismaOn = !!prisma?.connected;
  const tabs = tabsFor(prismaOn);
  const gameId = cur?.gameId ?? null;
  const game = useGame(gameId).data;
  const ach = useAchievements(gameId).data;
  const sessionStart = game?.sessions.find((s) => s.endedAt === null)?.startedAt ?? null;
  const opts = usePrismaOptions(gameId ?? 0, prismaOn && gameId !== null).data;
  const canRecState = !!prisma?.caps.includes("capture.record_state");
  const liveRec = opts?.game?.recording ?? opts?.recording;
  useEffect(() => {
    if (!canRecState || liveRec === undefined) return;
    setRecSince((s) => (liveRec ? (s ?? Date.now()) : null));
  }, [canRecState, liveRec]);

  useOverlayEvents(
    (o) => {
      closing.current = false;
      setCur(o);
      stick.current = false;
      setStamp(Date.now());
      setTab("home");
      setFoc(null);
      refreshOnOpen(qc, o.gameId);
      // Dois quadros: o estado fechado pinta antes, e a transição corre.
      requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)));
    },
    () => close(),
  );
  // O controle no navegador pediu para voltar: LB/RB trocam de aba.
  useOverlayPad((a) => {
    if (a === "prev" || a === "next") pickTab(wrapTab(tabs, tab, a === "next" ? 1 : -1));
  });
  // Com o cursor do analógico apontando, o A é um clique (o launcher manda), não o foco.
  useOverlayStick((on) => {
    stick.current = on;
    if (on) setFoc(null);
  });

  // O AFK abre e fecha e as opções do Prisma mudam com o overlay aberto: ouve sem polling.
  useEffect(() => listenSessionChanged(qc), [qc]);
  useEffect(() => listenOverlayCoreEvents(qc), [qc]);

  // Faixa do overlay da Steam: uma vez por jogo da Steam. Com "em todos os jogos" ele já está
  // desligado de vez e a faixa (que fala do desligar por jogo) não vale.
  useEffect(() => {
    if (!open || !game || game.source !== "steam") return;
    void overlayEverywhere()
      .catch(() => false)
      .then(async (all) => !all && !(await markOnce(OVERLAY_STEAM_BANNER_KEY, game.id)) && setBanner(true));
  }, [open, game]);

  // Sem o Prisma a aba dele some; quem estava nela volta à Principal.
  useEffect(() => {
    if (!tabs.includes(tab)) setTab("home");
  }, [tabs, tab]);

  function close() {
    if (closing.current) return;
    closing.current = true;
    setOpen(false);
    setBanner(false);
    void overlayBrowserClose().catch(() => undefined);
    setTimeout(() => void overlayClose().catch(() => undefined), CLOSE_MS);
  }

  function saveReplay() {
    api
      .prismaSaveReplay()
      .then(() => {
        setReplayFlash((n) => n + 1);
        toast.show(t("prisma.replaySaved"));
      })
      .catch((e: unknown) => toast.show(errorText(e), { tone: "error" }));
  }

  function setFoc(el: HTMLElement | null) {
    foc.current?.classList.remove("ov-foc");
    foc.current = el;
    if (!el) return;
    el.classList.add("ov-foc");
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  const tabEl = (id: Tab) => stage.current?.querySelector<HTMLElement>(`[data-tab="${id}"]`) ?? null;

  function pickTab(next: Tab) {
    setDx(tabs.indexOf(next) >= tabs.indexOf(tab) ? 40 : -40);
    setTab(next);
  }

  function onAction(a: Action) {
    if (!open || closing.current) return;
    if (overlayMenu.act) return overlayMenu.act(a);
    if (a === "back") return close();
    if (a === "prev" || a === "next") return pickTab(wrapTab(tabs, tab, a === "next" ? 1 : -1));
    if (a === "filters") return void (prismaOn && saveReplay());
    if (a !== "confirm" && a !== "up" && a !== "down" && a !== "left" && a !== "right") return;
    if (a === "confirm" && stick.current) return;
    const root = stage.current;
    if (!root) return;
    // As abas só trocam com LB/RB: o direcional nunca para nelas.
    const all = focusables(root).filter((el) => !el.dataset.tab);
    const now = foc.current && foc.current.isConnected && all.includes(foc.current) ? foc.current : null;
    // O primeiro toque só mostra onde o foco está: o primeiro item do painel.
    if (!now) {
      const panel = root.querySelector(".ov-panel");
      return setFoc((panel && focusables(panel)[0]) ?? all[0] ?? null);
    }
    if (a === "confirm") return adjustable(now) && now instanceof HTMLSelectElement ? nudge(now, 1) : now.click();
    const side = a === "left" || a === "right";
    if (side && adjustable(now)) return nudge(now, a === "right" ? 1 : -1);
    const next = nextFocus(now, all, a);
    if (next) setFoc(next);
  }

  const { mode, kind } = useOverlayInput(cur !== null, onAction);
  const glyphs = useSetting(GLYPHS_KEY, "auto").value;

  // A pílula clara corre até a aba escolhida.
  const pill = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = tabEl(tab);
    if (!el || !pill.current) return;
    pill.current.style.left = `${el.offsetLeft}px`;
    pill.current.style.width = `${el.offsetWidth}px`;
  });

  const tabLabel = (id: Tab) => t(`overlay.tab.${id}`);
  const logo = game?.art.logo?.path;

  return (
    <PadKindProvider value={glyphKind(glyphs, kind)}>
      {open && <PushToTalk />}
      <div className={`ov${open ? " open" : ""}${banner ? " has-banner" : ""}`} data-in={mode} data-testid="overlay">
        {cur?.shot && <img className="ov-shot" src={`${assetUrl(cur.shot)}?v=${stamp}`} alt="" draggable={false} />}
        <div className="ov-scrim" onClick={close} />
        <div className="ov-stage" ref={stage} style={{ ["--k" as string]: k }}>
          <header className="ov-top ov-in" style={{ ["--i" as string]: 0 }}>
            <div className="ov-logo">
              {logo ? <img src={assetUrl(logo)} alt={game?.name} /> : (game?.name ?? "")}
              <small>PRISMA LAUNCHER · OVERLAY</small>
            </div>
            <div className="ov-sp" />
            <ControllersHud className="ov-pads" active={open} />
            {recSince && (
              <div className="ov-recp" role="status">
                <i />
                REC
              </div>
            )}
            <Button className="ov-pill" onClick={close}>
              <span className="only-kb">
                <kbd>Esc</kbd>
              </span>
              <span className="only-pad">
                <Glyph action="back" />
              </span>
              {t("common.close")}
            </Button>
          </header>

          <nav className="ov-tabs ov-in" style={{ ["--i" as string]: 1 }} aria-label={t("overlay.tabs")}>
            <span className="only-pad">
              <Glyph action="lb" />
            </span>
            <span className="only-kb">
              <kbd>Q</kbd>
            </span>
            <div className="ov-tabrow" role="tablist">
              <span className="ov-tabpill" ref={pill} aria-hidden />
              {tabs.map((id) => (
                <Button
                  key={id}
                  role="tab"
                  className="ov-tab"
                  data-tab={id}
                  aria-selected={tab === id}
                  onClick={() => pickTab(id)}
                >
                  {tabLabel(id)}
                </Button>
              ))}
            </div>
            <span className="only-pad">
              <Glyph action="rb" />
            </span>
            <span className="only-kb">
              <kbd>E</kbd>
            </span>
          </nav>

          <main className="ov-panels ov-in" style={{ ["--i" as string]: 2 }}>
            {gameId !== null && (
              <section
                key={tab}
                className="ov-panel"
                role="tabpanel"
                aria-label={tabLabel(tab)}
                style={{ ["--dx" as string]: `${dx}px` }}
              >
                {tab === "home" && (
                  <HomePanel
                    gameId={gameId}
                    sessionStart={sessionStart}
                    rec={{ since: recSince, set: setRecSince }}
                    replayFlash={replayFlash}
                    onSaveReplay={saveReplay}
                  />
                )}
                {tab === "social" && (
                  <div className="ov-card ov-host">
                    <FriendsPage inOverlay />
                  </div>
                )}
                {tab === "prisma" && (
                  <PrismaPanel gameId={gameId} />
                )}
                {tab === "achievements" && (
                  <div className="ov-card ov-host">
                    {ach && ach.items.length ? (
                      <FilteredAchievements items={ach.items} />
                    ) : (
                      <p className="ov-note">{t("overlay.noAchievements")}</p>
                    )}
                  </div>
                )}
                {tab === "captures" && (
                  <div className="ov-card ov-host">
                    <CapturesSection id={gameId} />
                  </div>
                )}
                {tab === "browser" && <BrowserPanel game={game?.name ?? null} />}
              </section>
            )}
          </main>

          {banner && (
            <div className="ov-banner" role="status">
              <p>{t("overlay.steamBanner")}</p>
              <Button className="ov-pill" onClick={() => setBanner(false)}>
                {t("common.close")}
              </Button>
            </div>
          )}

          <footer className="ov-foot ov-in" style={{ ["--i" as string]: 3 }}>
            <span className="h only-pad">
              <Glyph action="confirm" />
              {t("overlay.choose")}
            </span>
            <span className="h only-pad">
              <Glyph action="lbrb" />
              {t("overlay.tabs")}
            </span>
            {prismaOn && (
              <span className="h only-pad">
                <Glyph action="filters" />
                {t("prisma.saveReplay")}
              </span>
            )}
            <span className="h only-kb">
              <kbd>Q</kbd>
              <kbd>E</kbd>
              {t("overlay.tabs")}
            </span>
            {prismaOn && (
              <span className="h only-kb">
                <kbd>R</kbd>
                {t("prisma.saveReplay")}
              </span>
            )}
            <span className="ov-sp" />
            <span className="h">
              <span className="only-kb">
                <kbd>Shift+Tab</kbd>
              </span>
              {t("overlay.toggle")}
            </span>
          </footer>
        </div>
      </div>
      <NotificationCenter
        placement="desk"
        onOpen={(target) => {
          if (!open) setOpen(true);
          if (target?.kind === "conv" || target?.kind === "requests" || target?.kind === "files") {
            pickTab("social");
          }
        }}
        onAction={(payload) => {
          void import("../social/notify/actions")
            .then(({ executeNoticeAction }) => executeNoticeAction(payload))
            .catch((e: unknown) => toast.show(errorText(e), { tone: "error" }));
        }}
      />
    </PadKindProvider>
  );
}
