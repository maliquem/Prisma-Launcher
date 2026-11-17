import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { startCoreEvents } from "./data/events";
import { useAppearance } from "./data/settings";
import { ScreenModeProvider, useScreenMode } from "./data/screenMode";
import { useSetting } from "./data/queries";
import Shell from "./desktop/Shell";
import { WELCOME_DONE_KEY } from "./desktop/settings/General";
import Welcome from "./desktop/welcome/Welcome";
import TvApp from "./tv/TvApp";
import ErrorBoundary from "./ui/ErrorBoundary";
import { ToastProvider } from "./ui/Toast";
import { useSocial } from "./data/social/useSocial";
import { useQueryClient } from "@tanstack/react-query";
import { onNoticeOpen } from "./data/social/noticeBus";
import { requestOpen } from "./data/social/notices";
import { onFriendLink } from "./data/social/api";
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
  useEffect(() => {
    void seedPresence();
    return onNoticeOpen(requestOpen);
  }, []);
  // Link de amigo: abre Amigos com a tela de adicionar preenchida.
  useEffect(() => onFriendLink((link) => requestOpen({ kind: "add", link })), []);
  return <NotificationCenter placement={tv ? "tv" : "desk"} onOpen={requestOpen} />;
}

function Screen() {
  const mode = useScreenMode().mode;
  const welcome = useSetting(WELCOME_DONE_KEY, "");
  if (welcome.isPending) return null;
  // A boas-vindas é só desktop; ao terminar, segue o modo escolhido.
  if (welcome.value !== "true") {
    return (
      <ToastProvider>
        <Welcome />
      </ToastProvider>
    );
  }
  return mode === "tv" ? <TvApp /> : <Shell />;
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
