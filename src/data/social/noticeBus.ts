import { listen } from "@tauri-apps/api/event";
import type { Notice, NoticeTarget } from "./types";

function on<T>(name: string, cb: (v: T) => void): () => void {
  let stop: (() => void) | undefined;
  let cancelled = false;
  listen<T>(name, (ev) => cb(ev.payload))
    .then((u) => (cancelled ? u() : (stop = u)))
    .catch(() => {
      // Fora do Tauri não há eventos.
    });
  return () => {
    cancelled = true;
    stop?.();
  };
}

/** Na janela de avisos: cada aviso que o Rust manda. */
export const onNotice = (cb: (n: Notice) => void) => on<Notice>("notice", cb);
/** Na `main`: o clique num aviso da janela própria. */
export const onNoticeOpen = (cb: (t: NoticeTarget | null) => void) => on<NoticeTarget | null>("notice-open", cb);
