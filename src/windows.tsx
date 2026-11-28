import { lazy, Suspense, type ComponentType, type ReactElement } from "react";

// Cada janela carrega só o próprio pedaço do bundle: a de avisos, que sobe escondida junto com o
// social, não lê o código da biblioteca e da tela cheia.
const LOADERS: Record<string, () => Promise<ComponentType>> = {
  avisos: () => import("./social/notify/NoticeWindow").then((m) => m.NoticeWindow),
  "hud-voz": () => import("./social/voice/VoiceHudWindow").then((m) => m.VoiceHudWindow),
  overlay: () => import("./overlay/OverlayWindow").then((m) => m.OverlayWindow),
  amigos: () => import("./desktop/friends/FriendsWindow").then((m) => m.FriendsWindow),
  main: () => import("./App").then((m) => m.default),
};

/** O componente raiz de cada janela, pelo rótulo do Tauri (qualquer outro é a principal). */
export function rootLoader(label: string): () => Promise<ComponentType> {
  return LOADERS[label] ?? LOADERS.main;
}

// lazy() só carrega quando monta: criar um por janela não lê nada.
const ROOTS = Object.fromEntries(
  Object.entries(LOADERS).map(([k, load]) => [k, lazy(() => load().then((c) => ({ default: c })))]),
);

/** O que montar em cada janela, pelo rótulo do Tauri. */
export function pickRoot(label: string): ReactElement {
  const Root = ROOTS[label] ?? ROOTS.main;
  return (
    <Suspense fallback={null}>
      <Root />
    </Suspense>
  );
}
