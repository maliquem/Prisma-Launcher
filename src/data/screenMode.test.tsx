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
});
