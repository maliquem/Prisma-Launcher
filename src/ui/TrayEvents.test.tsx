import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const social = vi.hoisted(() => ({ socialShowMain: vi.fn(async () => {}) }));
vi.mock("../data/social/api", () => social);
const launch = vi.hoisted(() => vi.fn(async () => {}));
const resolveConflict = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}));
const showNotices = vi.hoisted(() => vi.fn((..._args: unknown[]) => {}));
vi.mock("../desktop/grid/useLaunch", () => ({
  useLaunch: () => launch,
  resolveLaunchConflict: (...args: unknown[]) => resolveConflict(...args),
  showLaunchNotices: (...args: unknown[]) => showNotices(...args),
}));
const games = vi.hoisted(() => [
  { id: 1, name: "Um", source: "manual", installed: true },
  {
    id: 2,
    name: "Dois discos",
    source: "emulator",
    installed: true,
    launch: { kind: "emulator", discs: ["a.chd", "b.chd"] },
  },
]);
vi.mock("../desktop/LibraryContext", () => ({ useLibrary: () => ({ games }) }));
const handlers = vi.hoisted(() => new Map<string, (payload: unknown) => void>());
vi.mock("../data/social/noticeBus", () => ({
  on: (name: string, cb: (payload: unknown) => void) => {
    handlers.set(name, cb);
    return () => handlers.delete(name);
  },
}));

const eventsMock = vi.hoisted(() => ({
  takeLaunchConflict: vi.fn(async () => null as unknown),
  takeLaunchNotices: vi.fn(async () => null as unknown),
  takeLaunchError: vi.fn(async () => null as unknown),
}));
vi.mock("../data/events", () => eventsMock);
const toastShow = vi.hoisted(() => vi.fn());
vi.mock("./Toast", async (importOriginal) => {
  const orig = await importOriginal<typeof import("./Toast")>();
  return { ...orig, useToast: () => ({ show: toastShow }) };
});

import TrayEvents from "./TrayEvents";
import { StoreChoiceProvider } from "../desktop/grid/storeChoice";
import { ToastProvider } from "./Toast";

const emit = (name: string, payload?: unknown) => act(async () => handlers.get(name)?.(payload));

function renderTray(onSettings = () => {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <StoreChoiceProvider view={() => null}>
          <TrayEvents onSettings={onSettings} />
        </StoreChoiceProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("pedidos do menu da bandeja", () => {
  test("jogo sem pergunta abre sem trazer a janela; com disco a escolher, a janela volta antes", async () => {
    renderTray();
    await emit("tray-play", 1);
    expect(launch).toHaveBeenLastCalledWith(games[0]);
    expect(social.socialShowMain).not.toHaveBeenCalled();
    await emit("tray-play", 2);
    expect(social.socialShowMain).toHaveBeenCalled();
    expect(launch).toHaveBeenLastCalledWith(games[1]);
    await emit("tray-play", 99);
    expect(launch).toHaveBeenCalledTimes(2);
  });

  test("Configurações abrem, menos com um diálogo aberto", async () => {
    const onSettings = vi.fn();
    renderTray(onSettings);
    await emit("tray-settings");
    expect(onSettings).toHaveBeenCalledTimes(1);
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    await emit("tray-settings");
    expect(onSettings).toHaveBeenCalledTimes(1);
    dialog.remove();
  });

  test("atalho a frio consome conflito/erro via take uma só vez sem duplicar", async () => {
    const conflict = {
      gameId: 1,
      gameName: "Um",
      displayName: "Um",
      localChangedAt: 20,
      slot: { name: "s.zip", at: 10, pc: "NB", size: 1, beforeRestore: false, sameAsLocal: false, label: null, pinned: false },
    };
    eventsMock.takeLaunchConflict.mockResolvedValueOnce(conflict);
    renderTray();
    await act(async () => {});
    // Evento emitido em paralelo encontra a fila já vazia (zero duplicação).
    await emit("launch-conflict");
    expect(resolveConflict).toHaveBeenCalledTimes(1);

    eventsMock.takeLaunchError.mockResolvedValueOnce({ code: "save_failed", params: { saveCode: "no_login", reason: "sem login" } });
    await emit("launch-error");
    expect(toastShow).toHaveBeenCalledWith(expect.any(String), { tone: "error" });
  });
});
