import { useCallback, useEffect, useRef, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { startCoreEvents } from "./data/events";
import { useAppearance } from "./data/settings";
import { ScreenModeProvider, useScreenMode } from "./data/screenMode";
import Shell from "./desktop/Shell";
import TvApp from "./tv/TvApp";
import ErrorBoundary from "./ui/ErrorBoundary";
import { useSocial } from "./data/social/useSocial";
import { useQueryClient } from "@tanstack/react-query";
import { onNoticeOpen, onSharedConversation } from "./data/social/noticeBus";
import { requestOpen } from "./data/social/notices";
import { socialOpenFriends, socialShowMain } from "./data/social/api";
import { setRemoteConversation, shareSocialState } from "./data/social/events";
import type { NoticeTarget } from "./data/social/types";
import { NotificationCenter } from "./social/notify/NotificationCenter";
import { notifyFor, seedPresence } from "./social/notify/feed";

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
  useSocial((e) => void notifyFor(qc, e));
  const tvRef = useRef(tv);
  tvRef.current = tv;
  // Desktop: o destino abre na janela de Amigos. Tela cheia: a principal volta e abre lá dentro.
  const open = useCallback((t: NoticeTarget | null) => {
    if (tvRef.current) {
      void socialShowMain().catch(() => {});
      requestOpen(t);
    } else {
      void socialOpenFriends(t?.kind === "conv" ? t.conv : null).catch(() => {});
    }
  }, []);
  useEffect(() => {
    void seedPresence();
    const a = onNoticeOpen(open);
    const b = onSharedConversation(setRemoteConversation);
    const c = shareSocialState(qc);
    return () => {
      a();
      b();
      c();
    };
  }, [open, qc]);
  return <NotificationCenter placement={tv ? "tv" : "desk"} onOpen={open} />;
}

function Screen() {
  return useScreenMode().mode === "tv" ? <TvApp /> : <Shell />;
}

export default function App() {
  const [client] = useState(() => queryClient);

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
            <Screen />
          </ScreenModeProvider>
        </Appearance>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
