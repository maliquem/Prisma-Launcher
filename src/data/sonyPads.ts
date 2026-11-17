import { listen } from "@tauri-apps/api/event";

/** Um controle no formato da Gamepad API, com os botões já como apertado ou não. */
export type NativePad = { index: number; id: string; buttons: boolean[]; axes: number[] };

type Payload = [number, { buttons: boolean[]; axes: number[] } | null];

const pads = new Map<number, NativePad>();

/**
 * Ouve os controles da Sony lidos pelo Rust (pelo Bluetooth o WebView2 não os mostra na
 * Gamepad API). Devolve a função que para de ouvir.
 */
export function watchSonyPads(): () => void {
  let stop: (() => void) | null = null;
  let done = false;
  listen<Payload>("sony-pad", ({ payload: [id, s] }) => {
    // Índices altos: não colidem com os da Gamepad API.
    if (s) pads.set(id, { index: 1000 + id, id: "Sony (Vendor: 054c)", ...s });
    else pads.delete(id);
  })
    .then((u) => (done ? u() : (stop = u)))
    .catch(() => {});
  return () => {
    done = true;
    stop?.();
    pads.clear();
  };
}

export const sonyPads = (): NativePad[] => [...pads.values()];
