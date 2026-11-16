import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { startCoreEvents } from "./data/events";
import { useAppearance } from "./data/settings";
import { ScreenModeProvider, useScreenMode } from "./data/screenMode";
import Shell from "./desktop/Shell";
import TvApp from "./tv/TvApp";
import ErrorBoundary from "./ui/ErrorBoundary";
import { useSocial } from "./data/social/useSocial";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

/** Aplica idioma e tema; fica dentro do provider porque lê configurações. */
function Appearance({ children }: { children: React.ReactNode }) {
  useAppearance();
  return <>{children}</>;
}

/** Ouve o social na janela principal. */
function SocialEvents() {
  useSocial();
  return null;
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
