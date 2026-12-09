import { listen } from "@tauri-apps/api/event";

/** Um controle no formato da Gamepad API, com os botões já como apertado ou não. */
export type NativePad = { index: number; id: string; buttons: boolean[]; axes: number[] };

type Payload = [number, { buttons: boolean[]; axes: number[] } | null];

const pads = new Map<number, NativePad>();
const xinput = new Map<number, NativePad>();

/**
 * Ouve os controles lidos pelo Rust: Sony pelo HID (pelo Bluetooth o WebView2 não os mostra na
 * Gamepad API) e XInput (cobre controles virtuais como Steam Input que o WebView2 também perde).
 * Devolve a função que para de ouvir.
 */
export function watchSonyPads(): () => void {
  const stops: (() => void)[] = [];
  let done = false;
  const sub = (event: string, map: Map<number, NativePad>, base: number, label: string) => {
    listen<Payload>(event, ({ payload: [id, s] }) => {
      // Índices altos: não colidem com os da Gamepad API.
      if (s) map.set(id, { index: base + id, id: label, ...s });
      else map.delete(id);
    })
      .then((u) => (done ? u() : stops.push(u)))
      .catch(() => {});
  };
  sub("sony-pad", pads, 1000, "Sony (Vendor: 054c)");
  sub("xinput-pad", xinput, 2000, "XInput (Vendor: 045e)");
  return () => {
    done = true;
    for (const s of stops) s();
    pads.clear();
    xinput.clear();
  };
}

export const sonyPads = (): NativePad[] => [...pads.values()];
export const xinputPads = (): NativePad[] => [...xinput.values()];
