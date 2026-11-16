import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const api = vi.hoisted(() => ({
  startFullscreen: vi.fn(async () => false),
  getSetting: vi.fn(async (_k: string): Promise<string | null> => null),
}));
const win = vi.hoisted(() => ({ setFullscreen: vi.fn(async (_on: boolean) => {}) }));
vi.mock("./api", () => api);
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => win }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { ScreenModeProvider, useScreenMode, type ScreenMode } from "./screenMode";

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

  test("com animação, o hexágono cobre a troca e a tela muda no meio dele", async () => {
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

  test("com as transições desligadas a troca é direta, sem o hexágono", async () => {
    api.getSetting.mockImplementation(async (k) => (k === "ui.anim_transitions" ? "false" : null));
    mount();
    await act(async () => sm.enter());
    expect(sm.mode).toBe("tv");
    expect(document.querySelector(".lm")).toBeNull();
  });
});
