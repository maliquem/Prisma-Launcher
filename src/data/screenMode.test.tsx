import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const api = vi.hoisted(() => ({
  startFullscreen: vi.fn(async () => false),
  getSetting: vi.fn(async (_k: string): Promise<string | null> => null),
  trayRefresh: vi.fn(async () => {}),
}));
const win = vi.hoisted(() => ({ setFullscreen: vi.fn(async (_on: boolean) => {}) }));
vi.mock("./api", () => api);
const social = vi.hoisted(() => ({ socialShowMain: vi.fn(async () => {}) }));
vi.mock("./social/api", () => social);
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => win }));
const handlers = vi.hoisted(() => new Map<string, (e: { payload: unknown }) => void>());
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, cb: (e: { payload: unknown }) => void) => {
    handlers.set(name, cb);
    return () => handlers.delete(name);
  }),
}));

import { PAD_REARM_MS, ScreenModeProvider, useScreenMode, type ScreenMode } from "./screenMode";

let sm: ScreenMode;
function Grab() {
  sm = useScreenMode();
  return null;
}
const mount = () =>
  render(
    <ScreenModeProvider>
      <Grab />
    </ScreenModeProvider>,
  );

beforeEach(() => vi.clearAllMocks());

describe("modo de tela", () => {
  test("abre em tv quando o argumento pede", async () => {
    api.startFullscreen.mockResolvedValueOnce(true);
    mount();
    await waitFor(() => expect(sm.mode).toBe("tv"));
    expect(win.setFullscreen).toHaveBeenCalledWith(true);
    expect(api.trayRefresh).toHaveBeenCalledTimes(1);
  });

  test("abre em tv pela configuração", async () => {
    api.getSetting.mockImplementation(async (k) => (k === "ui.start_fullscreen" ? "1" : null));
    mount();
    await waitFor(() => expect(sm.mode).toBe("tv"));
  });

  test("sem pedido abre no desktop", async () => {
    api.getSetting.mockResolvedValue(null);
    mount();
    await act(async () => {});
    expect(sm.mode).toBe("desktop");
  });

  test("enter chama setFullscreen(true) e exit chama setFullscreen(false)", async () => {
    api.getSetting.mockResolvedValue(null);
    mount();
    await act(async () => sm.enter());
    expect(win.setFullscreen).toHaveBeenLastCalledWith(true);
    expect(sm.mode).toBe("tv");
    await act(async () => sm.exit());
    expect(win.setFullscreen).toHaveBeenLastCalledWith(false);
    expect(sm.mode).toBe("desktop");
  });

  test("com animação, a Gema cobre a troca e a tela muda no meio dela", async () => {
    api.getSetting.mockResolvedValue(null);
    const animate = vi.fn(() => ({ cancel() {} }));
    Element.prototype.animate = animate as unknown as Element["animate"];
    try {
      mount();
      void sm.enter();
      await waitFor(() => expect(document.querySelector(".lm[data-kind=enter]")).not.toBeNull());
      expect(sm.mode).toBe("desktop");
      await waitFor(() => expect(sm.mode).toBe("tv"), { timeout: 3000 });
      expect(animate).toHaveBeenCalled();
      await waitFor(() => expect(document.querySelector(".lm")).toBeNull(), { timeout: 3000 });
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate;
    }
  });

  test("com as transições desligadas a troca é direta, sem a Gema", async () => {
    api.getSetting.mockImplementation(async (k) => (k === "ui.anim_transitions" ? "false" : null));
    mount();
    await act(async () => sm.enter());
    expect(sm.mode).toBe("tv");
    expect(document.querySelector(".lm")).toBeNull();
  });
});

describe("botão Guia", () => {
  const guide = (held: boolean) => act(() => handlers.get("pad-guide")?.({ payload: held }));
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  test("segurar 1 s abre a tela cheia e o mesmo 1 s nela volta ao desktop", async () => {
    vi.useFakeTimers();
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    try {
      mount();
      await wait(0);
      guide(true);
      await wait(900);
      expect(sm.mode).toBe("desktop");
      await wait(200);
      expect(sm.mode).toBe("tv");
      guide(false);
      guide(true);
      await wait(900);
      expect(sm.mode).toBe("tv");
      await wait(200);
      expect(sm.mode).toBe("desktop");
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  test("soltar antes do tempo ou sem foco não muda nada", async () => {
    vi.useFakeTimers();
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    try {
      mount();
      await wait(0);
      guide(true);
      await wait(500);
      guide(false);
      await wait(1000);
      expect(sm.mode).toBe("desktop");
      focus.mockReturnValue(false);
      guide(true);
      await wait(1500);
      expect(sm.mode).toBe("desktop");
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });
});

describe("controle conectado", () => {
  const settings = (values: Record<string, string>) => api.getSetting.mockImplementation(async (k) => values[k] ?? null);
  const on = { "tv.openOnController": "true", "welcome.done": "true", "ui.anim_transitions": "false" };
  const emit = (name: string, payload?: unknown) => act(async () => void (await handlers.get(name)?.({ payload })));
  async function open(values: Record<string, string>) {
    settings(values);
    mount();
    await act(async () => {});
  }

  test("conectar não é apertar: só o aviso de conexão do Rust passa para a tela cheia", async () => {
    await open(on);
    // Botões de um controle que já estava ligado (o Guia tocado e solto) não contam.
    await emit("pad-guide", true);
    await emit("pad-guide", false);
    expect(sm.mode).toBe("desktop");
    await emit("pad-connected");
    await waitFor(() => expect(sm.mode).toBe("tv"));
    expect(social.socialShowMain).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["com a opção desligada (o padrão)", { "welcome.done": "true" }],
    ["antes de terminar as boas-vindas", { "tv.openOnController": "true" }],
  ])("não abre %s", async (_name, values) => {
    await open(values);
    await emit("pad-connected");
    expect(sm.mode).toBe("desktop");
    expect(social.socialShowMain).not.toHaveBeenCalled();
  });

  test("logo depois de sair da tela cheia não volta; passado o intervalo, volta", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    try {
      await open(on);
      await act(async () => sm.enter());
      await act(async () => sm.exit());
      await emit("pad-connected");
      expect(sm.mode).toBe("desktop");
      now.mockReturnValue(1000 + PAD_REARM_MS);
      await emit("pad-connected");
      await waitFor(() => expect(sm.mode).toBe("tv"));
    } finally {
      now.mockRestore();
    }
  });

  test("não passa por cima de um diálogo aberto", async () => {
    await open(on);
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    try {
      await emit("pad-connected");
      expect(sm.mode).toBe("desktop");
    } finally {
      dialog.remove();
    }
  });
});
