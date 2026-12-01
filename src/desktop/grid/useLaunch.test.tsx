import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../data/api", () => ({
  launchGame: vi.fn(async () => ({ status: "launched", downloadedFrom: null, emuState: null, warnings: [], syncRan: false })),
  launchUsesDiscs: vi.fn(async () => false),
}));
const backupFail = vi.hoisted(() => ({ cb: null as ((e: { code: string; reason: string }) => void) | null }));
vi.mock("../../data/social/api", () => ({ socialShowMain: vi.fn(async () => {}) }));
vi.mock("../../data/events", () => ({
  listenSavesBackupFailed: (cb: (e: { code: string; reason: string }) => void) => {
    backupFail.cb = cb;
    return () => {};
  },
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { ToastProvider } from "../../ui/Toast";
import DesktopStoreChoice from "../game/StorePickDialog";
import type { Entry } from "./storeChoice";
import { resetLaunches, useBackupOnClose, useLaunch } from "./useLaunch";

const entry = (id: number, name: string, source = "steam"): Entry => ({ id, name, source, installed: true }) as Entry;
const SILKSONG = entry(1, "Hollow Knight: Silksong");
const HADES = entry(2, "Hades II");

const conflictSlot = {
  name: "2026-12-01 - NOTEBOOK.zip",
  at: 200,
  pc: "NOTEBOOK",
  size: 100,
  beforeRestore: false,
  sameAsLocal: false,
  label: null,
  pinned: false,
};

let launch: (g: Entry) => Promise<void>;
function Probe() {
  launch = useLaunch();
  useBackupOnClose();
  return null;
}
function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <DesktopStoreChoice>
          <Probe />
        </DesktopStoreChoice>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  resetLaunches();
  setLang("pt-BR");
});

describe("lançamento e backup de saves via núcleo", () => {
  test("lançamento direto: delega ao launchGame e mostra avisos retornados", async () => {
    vi.mocked(api.launchGame).mockResolvedValueOnce({
      status: "launched",
      downloadedFrom: "NOTEBOOK",
      emuState: {
        id: "duckstation",
        name: "DuckStation",
        version: "0.1-7400",
        saves: true,
        states: true,
        hasStates: true,
        dir: "",
        last: null,
        stateFrom: { pc: "NOTEBOOK", version: "0.1-7390" },
        files: [],
      },
      warnings: [],
      syncRan: true,
    });
    mount();
    await act(() => launch(HADES));
    expect(api.launchGame).toHaveBeenCalledWith(2);
    expect(await screen.findByText("Save do NOTEBOOK baixado antes de abrir.")).toBeInTheDocument();
    expect(await screen.findByText(/0\.1-7390/)).toBeInTheDocument();
  });

  test("conflito no núcleo: pergunta; Este PC chama launchGame com choice local e Outro PC com remote", async () => {
    vi.mocked(api.launchGame)
      .mockResolvedValueOnce({
        status: "conflict",
        gameId: 1,
        gameName: "Hollow Knight: Silksong",
        displayName: "Hollow Knight: Silksong",
        localChangedAt: 300,
        slot: conflictSlot,
      })
      .mockResolvedValueOnce({ status: "launched", downloadedFrom: null, emuState: null, warnings: [], syncRan: true });
    mount();
    let done!: Promise<void>;
    act(() => void (done = launch(SILKSONG)));
    const dlg = await screen.findByTestId("save-keep");
    fireEvent.click(within(dlg).getByRole("button", { name: /Este PC/ }));
    await act(() => done);
    expect(api.launchGame).toHaveBeenNthCalledWith(1, 1);
    expect(api.launchGame).toHaveBeenNthCalledWith(2, 1, null, null, {
      kind: "local",
      game: "Hollow Knight: Silksong",
    });

    vi.mocked(api.launchGame)
      .mockResolvedValueOnce({
        status: "conflict",
        gameId: 1,
        gameName: "Hollow Knight: Silksong",
        displayName: "Hollow Knight: Silksong",
        localChangedAt: 300,
        slot: conflictSlot,
      })
      .mockResolvedValueOnce({ status: "launched", downloadedFrom: null, emuState: null, warnings: [], syncRan: true });
    act(() => void (done = launch(SILKSONG)));
    fireEvent.click(within(await screen.findByTestId("save-keep")).getByRole("button", { name: /NOTEBOOK/ }));
    await act(() => done);
    expect(api.launchGame).toHaveBeenLastCalledWith(1, null, null, {
      kind: "remote",
      game: "Hollow Knight: Silksong",
      slot: conflictSlot.name,
    });
  });

  test("Esc no conflito desiste sem reenviar escolha; erro save_failed mostra texto traduzido", async () => {
    vi.mocked(api.launchGame).mockResolvedValueOnce({
      status: "conflict",
      gameId: 1,
      gameName: "Hollow Knight: Silksong",
      displayName: "Hollow Knight: Silksong",
      localChangedAt: 300,
      slot: conflictSlot,
    });
    mount();
    let done!: Promise<void>;
    act(() => void (done = launch(SILKSONG)));
    fireEvent.keyDown(await screen.findByTestId("save-keep"), { key: "Escape" });
    await act(() => done);
    expect(api.launchGame).toHaveBeenCalledTimes(1);

    vi.mocked(api.launchGame).mockRejectedValueOnce({ code: "save_failed", params: { saveCode: "drive", reason: "x" } });
    await act(() => launch(HADES));
    expect(await screen.findByText("Não deu para falar com o Google Drive. Tente de novo.")).toBeInTheDocument();
  });

  test("falha de backup ao fechar vinda do núcleo vira aviso na tela", async () => {
    mount();
    act(() => backupFail.cb?.({ code: "drive", reason: "sem rede" }));
    expect(await screen.findByText("Não deu para falar com o Google Drive. Tente de novo.")).toBeInTheDocument();
  });
});
