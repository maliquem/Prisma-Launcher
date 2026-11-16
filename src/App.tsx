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

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

/** Aplica idioma e tema; fica dentro do provider porque lê configurações. */
function Appearance({ children }: { children: React.ReactNode }) {
  useAppearance();
  return <>{children}</>;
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
            <Screen />
          </ScreenModeProvider>
        </Appearance>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
