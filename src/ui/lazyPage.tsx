import { lazy, Suspense, useState, type ComponentType } from "react";

/** Espera depois de subir antes de pré-carregar as telas raras: longe da abertura animada. */
const PRELOAD_AFTER_MS = 4000;

/**
 * Tela rara num pedaço separado do bundle, carregada sem piscar: pré-carrega ociosa uns segundos
 * depois de subir e, já carregada, monta direto sem passar pelo Suspense (nenhum quadro vazio).
 */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let mod: ComponentType<P> | undefined;
  let pending: Promise<{ default: ComponentType<P> }> | undefined;
  const get = () =>
    (pending ??= load().then((m) => {
      mod = m;
      return { default: m };
    }));
  const Lazy = lazy(get);
  function Page(props: P) {
    // Decidido uma vez por montagem: trocar de Lazy para o módulo no meio remontaria a tela.
    const [M] = useState(() => mod);
    if (M) return <M {...props} />;
    return (
      <Suspense fallback={null}>
        <Lazy {...props} />
      </Suspense>
    );
  }
  setTimeout(() => {
    const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 0));
    idle(() => void get().catch(() => {}));
  }, PRELOAD_AFTER_MS);
  return Page;
}
