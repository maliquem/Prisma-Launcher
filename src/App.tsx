import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { startCoreEvents } from "./data/events";
import { useAppearance } from "./data/settings";
import { ANIM_OPEN_KEY, ScreenModeProvider, useScreenMode, WELCOME_DONE_KEY } from "./data/screenMode";
import { LogoMotion, OPEN_MS, reducedMotion } from "./ui/LogoMotion";
import * as api from "./data/api";
import { useSetting } from "./data/queries";
import Shell from "./desktop/Shell";
import ErrorBoundary from "./ui/ErrorBoundary";
import { ToastProvider } from "./ui/Toast";
import { useSocial } from "./data/social/useSocial";
import { onNoticeAction, onNoticeOpen, onSharedConversation } from "./data/social/noticeBus";
import { executeNoticeAction } from "./social/notify/actions";
import { requestOpen, useNotices } from "./data/social/notices";
import { onFriendLink, socialOpenFriends, socialShowMain } from "./data/social/api";
import { setRemoteConversation, shareSocialState } from "./data/social/events";
import type { NoticeTarget } from "./data/social/types";
import { notifyFor, seedPresence } from "./social/notify/feed";

const Welcome = lazy(() => import("./desktop/welcome/Welcome"));
const TvApp = lazy(() => import("./tv/TvApp"));
const NotificationStack = lazy(async () => {
  const [{ NotificationCenter }, { useGameArt }] = await Promise.all([
    import("./social/notify/NotificationCenter"),
    import("./social/GameArt"),
  ]);
  return {
    default: function LazyNotificationStack(props: {
      placement: "desk" | "tv";
      onOpen: (t: NoticeTarget | null) => void;
    }) {
      const art = useGameArt();
      return <NotificationCenter {...props} art={art} />;
    },
  };
});

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

/** Aplica idioma e tema; fica dentro do provider porque lê configurações. */
function Appearance({ children }: { children: React.ReactNode }) {
  useAppearance();
  return <>{children}</>;
}

/** Ouve o social na janela principal, monta os avisos e abre o destino de um aviso clicado. */
function SocialEvents() {
  const qc = useQueryClient();
  const tv = useScreenMode().mode === "tv";
  const notices = useNotices();
  const [stackMounted, setStackMounted] = useState(false);
  useEffect(() => {
    if (notices.length > 0) setStackMounted(true);
  }, [notices.length]);
  useSocial((e) => void notifyFor(qc, e));
  const tvRef = useRef(tv);
  tvRef.current = tv;
  // Desktop: o destino abre na janela de Amigos. Tela cheia: a principal volta e abre lá dentro.
  const open = useCallback((t: NoticeTarget | null) => {
    if (tvRef.current) {
      void socialShowMain().catch(() => {});
      requestOpen(t);
    } else {
      void socialOpenFriends(t?.kind === "conv" ? t.conv : t?.kind === "files" ? "files" : null).catch(() => {});
    }
  }, []);
  useEffect(() => {
    void seedPresence();
    const a = onNoticeOpen(open);
    const b = onSharedConversation(setRemoteConversation);
    const c = shareSocialState(qc);
    const d = onNoticeAction((payload) => void executeNoticeAction(payload).catch(() => {}));
    return () => {
      a();
      b();
      c();
      d();
    };
  }, [open, qc]);
  // Link de amigo: abre Adicionar preenchido (na tela cheia aqui; no desktop, na janela de Amigos).
  useEffect(
    () =>
      onFriendLink((link) => {
        if (tvRef.current) requestOpen({ kind: "add", link });
        else void socialOpenFriends(null, link).catch(() => {});
      }),
    [],
  );
  if (!stackMounted && notices.length === 0) return null;
  return (
    <Suspense fallback={null}>
      <NotificationStack placement={tv ? "tv" : "desk"} onOpen={open} />
    </Suspense>
  );
}

function Screen() {
  const mode = useScreenMode().mode;
  const welcome = useSetting(WELCOME_DONE_KEY, "");
  if (welcome.isPending) return null;
  // A boas-vindas é só desktop; ao terminar, segue o modo escolhido.
  if (welcome.value !== "true") {
    return (
      <ToastProvider>
        <Suspense fallback={null}>
          <Welcome />
        </Suspense>
      </ToastProvider>
    );
  }
  return <Suspense fallback={null}>{mode === "tv" ? <TvApp /> : <Shell />}</Suspense>;
}

/** Abertura: a Gema abre em leque e o nome entra por cima do app, uma vez por execução. `onReady`: hora de montar o app. */
function Opening({ onReady }: { onReady: () => void }) {
  const [show, setShow] = useState(() => !reducedMotion());
  const on = useSetting(ANIM_OPEN_KEY, "true");
  const off = !show || on.value === "false";
  useEffect(() => {
    if (off) onReady();
  }, [off, onReady]);
  if (off) return null;
  // Enquanto lê a configuração, o fundo cobre o app para não piscar antes da abertura.
  if (on.isPending) return <div className="lm" data-kind="open" aria-hidden="true" />;
  return <LogoMotion kind="open" onSwap={onReady} onDone={() => setShow(false)} />;
}

export default function App() {
  const [client] = useState(() => queryClient);
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  // A varredura de abertura começa quando a animação termina: junto, disputava a máquina com ela.
  // Na primeira execução quem a pede é a boas-vindas.
  useEffect(() => {
    const t = setTimeout(async () => {
      if ((await api.getSetting(WELCOME_DONE_KEY).catch(() => null)) === "true") void api.refreshLibrary().catch(() => {});
    }, OPEN_MS);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    startCoreEvents(client)
      .then((unlisten) => {
        if (cancelled) unlisten();
        else stop = unlisten;
      })
      .catch(() => {
        // Fora do Tauri (vite no navegador) não há eventos.
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [client]);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={client}>
        <Appearance>
          <ScreenModeProvider>
            <SocialEvents />
            {ready && <Screen />}
            <Opening onReady={onReady} />
          </ScreenModeProvider>
        </Appearance>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
