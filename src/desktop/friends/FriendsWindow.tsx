import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { useCallback, useEffect, useRef } from "react";
import { listenOverlayCoreEvents } from "../../data/events";
import { useT } from "../../data/i18n";
import { onFriendsOpen, shareOpenConversation } from "../../data/social/noticeBus";
import { mirrorSocialState } from "../../data/social/events";
import { requestOpen } from "../../data/social/notices";
import { onFriendLink } from "../../data/social/api";
import { useSocial } from "../../data/social/useSocial";
import { useAppearance } from "../../data/settings";
import { PushToTalk } from "../../social/voice/usePushToTalk";
import { ToastProvider } from "../../ui/Toast";
import { PrismaMark } from "../../ui/icons";
import WindowControls from "../../ui/WindowControls";
import FriendsPage from "./FriendsPage";

const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });

/** A conversa pedida na URL de quem abriu a janela (`#conv=<id>`). */
export function convFromHash(hash: string): string | null {
  const m = /^#conv=([A-Za-z0-9-]{1,128})$/.exec(hash);
  return m ? m[1] : null;
}

function Inner() {
  const t = useT();
  useAppearance();
  useSocial();
  const conv = useRef<string | null>(null);
  // Não lidas e convites de grupo vêm da principal; eventos do núcleo mantêm o Prisma em dia.
  useEffect(() => mirrorSocialState(client), []);
  useEffect(() => listenOverlayCoreEvents(client), []);

  // Conversa pedida ao abrir (URL) ou com a janela já aberta (evento).
  useEffect(() => {
    const open = (c: string) =>
      requestOpen(c === "files" ? { kind: "files" } : { kind: "conv", conv: c });
    const first = convFromHash(window.location.hash);
    if (first) open(first);
    return onFriendsOpen(open);
  }, []);
  // Link de amigo que a principal mandou para cá: abre Adicionar preenchido.
  useEffect(() => onFriendLink((link) => requestOpen({ kind: "add", link })), []);

  // A principal só sabe da conversa aberta aqui enquanto esta janela está na frente.
  const share = useCallback(
    () => shareOpenConversation(document.hasFocus() && !document.hidden ? conv.current : null),
    [],
  );
  const onOpenConv = useCallback(
    (c: string | null) => {
      conv.current = c;
      share();
    },
    [share],
  );
  useEffect(() => {
    window.addEventListener("focus", share);
    window.addEventListener("blur", share);
    document.addEventListener("visibilitychange", share);
    return () => {
      window.removeEventListener("focus", share);
      window.removeEventListener("blur", share);
      document.removeEventListener("visibilitychange", share);
    };
  }, [share]);

  return (
    <main className="friends-window" aria-label={t("nav.friends")}>
      {/* Faixa da janela sem moldura: arrasta, duplo clique maximiza; o X só esconde. */}
      <header className="win-strip" data-tauri-drag-region>
        <h1 className="win-title" data-tauri-drag-region>
          <PrismaMark size={16} />
          {t("nav.friends")}
        </h1>
        <WindowControls />
      </header>
      <FriendsPage onOpenConv={onOpenConv} />
      <PushToTalk />
    </main>
  );
}

/** Raiz da janela "amigos": o social inteiro numa janela própria; fechar só esconde. */
export function FriendsWindow() {
  return (
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <Inner />
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}
