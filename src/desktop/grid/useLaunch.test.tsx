import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../data/api", () => ({
  launchGame: vi.fn(async () => {}),
  launchUsesDiscs: vi.fn(async () => false),
  listEmulators: vi.fn(async () => [{ id: 1, name: "DuckStation", preset: "duckstation", exe: "duck.exe", profiles: [{ id: 7 }] }]),
  emulatorDefaults: vi.fn(async () => ({ ps1: 7 })),
  getGame: vi.fn(async (id: number) => ({ id, launch: { kind: "emulator", rom: "x.cue", profile: null, platform: "ps1" } })),
}));
const ended = vi.hoisted(() => ({ cb: null as ((id: number) => void) | null }));
vi.mock("../../data/social/api", () => ({ socialShowMain: vi.fn(async () => {}) }));
vi.mock("../../data/events", () => ({
  listenSessionEnded: (cb: (id: number) => void) => {
    ended.cb = cb;
    return () => {};
  },
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { SaveError, setSavesProvider, type SavesProvider } from "../../data/saves";
import { sampleSaves } from "../../data/savesSample";
import { ToastProvider } from "../../ui/Toast";
import DesktopStoreChoice from "../game/StorePickDialog";
import type { Entry } from "./storeChoice";
import { resetLaunches, useBackupOnClose, useLaunch } from "./useLaunch";

const entry = (id: number, name: string, source = "steam"): Entry => ({ id, name, source, installed: true }) as Entry;
const SILKSONG = entry(1, "Hollow Knight: Silksong");
const HADES = entry(2, "Hades II");
const ELDEN = entry(3, "Elden Ring");
const STARDEW = entry(4, "Stardew Valley", "gog");

let p: SavesProvider;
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
  p = sampleSaves({ delay: 0 });
  setSavesProvider(p);
});

describe("backup de saves ao abrir e fechar", () => {
  test("em dia: sincroniza e abre direto", async () => {
    const sync = vi.spyOn(p, "sync");
    mount();
    await act(() => launch(STARDEW));
    expect(sync).toHaveBeenCalledWith("Stardew Valley");
    expect(api.launchGame).toHaveBeenCalledWith(4);
    expect(screen.queryByTestId("save-keep")).toBeNull();
  });

  test("baixou do outro PC: avisa e abre", async () => {
    mount();
    await act(() => launch(HADES));
    expect(api.launchGame).toHaveBeenCalledWith(2);
    expect(await screen.findByText("Save do NOTEBOOK baixado antes de abrir.")).toBeInTheDocument();
  });

  test("modo junto com a Steam: não sincroniza", async () => {
    const sync = vi.spyOn(p, "sync");
    mount();
    await act(() => launch(ELDEN));
    expect(sync).not.toHaveBeenCalled();
    expect(api.launchGame).toHaveBeenCalledWith(3);
  });

  test("mudou nos dois PCs: pergunta; este PC faz backup e abre", async () => {
    const backup = vi.spyOn(p, "backup");
    const restore = vi.spyOn(p, "restore");
    mount();
    let done!: Promise<void>;
    act(() => void (done = launch(SILKSONG)));
    const dlg = await screen.findByTestId("save-keep");
    expect(api.launchGame).not.toHaveBeenCalled();
    fireEvent.click(within(dlg).getByRole("button", { name: /Este PC/ }));
    await act(() => done);
    expect(backup).toHaveBeenCalledWith("Hollow Knight: Silksong");
    expect(restore).not.toHaveBeenCalled();
    expect(api.launchGame).toHaveBeenCalledWith(1);
  });

  test("mudou nos dois PCs: o outro PC restaura o slot dele", async () => {
    const restore = vi.spyOn(p, "restore");
    mount();
    let done!: Promise<void>;
    act(() => void (done = launch(SILKSONG)));
    fireEvent.click(within(await screen.findByTestId("save-keep")).getByRole("button", { name: /NOTEBOOK/ }));
    await act(() => done);
    expect(restore).toHaveBeenCalledWith("Hollow Knight: Silksong", expect.stringMatching(/NOTEBOOK\.zip$/));
    expect(api.launchGame).toHaveBeenCalledWith(1);
  });

  test("o restore do outro PC falhou: avisa e não abre com o save errado", async () => {
    vi.spyOn(p, "restore").mockRejectedValue(new SaveError("drive"));
    mount();
    let done!: Promise<void>;
    act(() => void (done = launch(SILKSONG)));
    fireEvent.click(within(await screen.findByTestId("save-keep")).getByRole("button", { name: /NOTEBOOK/ }));
    await act(() => done);
    expect(api.launchGame).not.toHaveBeenCalled();
    expect(await screen.findByText("Não deu para falar com o Google Drive. Tente de novo.")).toBeInTheDocument();
  });

  test("Esc na pergunta desiste e não abre", async () => {
    const backup = vi.spyOn(p, "backup");
    mount();
    let done!: Promise<void>;
    act(() => void (done = launch(SILKSONG)));
    fireEvent.keyDown(await screen.findByTestId("save-keep"), { key: "Escape" });
    await act(() => done);
    expect(backup).not.toHaveBeenCalled();
    expect(api.launchGame).not.toHaveBeenCalled();
  });

  test("falha do sync: avisa pelo código e abre assim mesmo", async () => {
    vi.spyOn(p, "sync").mockRejectedValue(new SaveError("drive"));
    mount();
    await act(() => launch(STARDEW));
    expect(api.launchGame).toHaveBeenCalledWith(4);
    expect(await screen.findByText("Não deu para falar com o Google Drive. Tente de novo.")).toBeInTheDocument();
  });

  test("ao fechar o jogo aberto pelo Launcher, faz o backup (também no modo junto); só uma vez e só dele", async () => {
    const backup = vi.spyOn(p, "backup");
    mount();
    await act(() => launch(STARDEW));
    await act(() => launch(ELDEN));
    act(() => ended.cb?.(4));
    act(() => ended.cb?.(4));
    await waitFor(() => expect(backup).toHaveBeenCalledTimes(1));
    expect(backup).toHaveBeenCalledWith("Stardew Valley");
    act(() => ended.cb?.(3));
    await waitFor(() => expect(backup).toHaveBeenCalledTimes(2));
    expect(backup).toHaveBeenLastCalledWith("Elden Ring");
  });

  test("jogo de emulador: sincroniza o emulador antes de abrir e faz o backup dele ao fechar", async () => {
    const sync = vi.spyOn(p, "syncEmulator");
    const backup = vi.spyOn(p, "backupEmulator");
    mount();
    const BOF = { ...entry(9, "Breath of Fire IV (PS1)", "emulator"), launch: { kind: "emulator", rom: "bof.cue", profile: null, platform: "ps1" } } as Entry;
    await act(() => launch(BOF));
    expect(sync).toHaveBeenCalledWith("duckstation");
    expect(api.launchGame).toHaveBeenCalledWith(9);
    // O state mais novo veio de outra versão do DuckStation (exemplo): avisa ao abrir.
    expect(await screen.findByText(/0\.1-7390/)).toBeInTheDocument();
    act(() => ended.cb?.(9));
    await waitFor(() => expect(backup).toHaveBeenCalledWith("duckstation"));
  });

  test("aberto fora do Launcher: faz o backup ao fechar, sem sincronizar antes", async () => {
    const o = await p.overview();
    vi.spyOn(p, "overview").mockResolvedValue({ ...o, games: o.games.map((g) => (g.name === "Elden Ring" ? { ...g, gameId: 30 } : g)) });
    const backup = vi.spyOn(p, "backup");
    const emu = vi.spyOn(p, "backupEmulator");
    mount();
    await waitFor(() => expect(p.overview).toHaveBeenCalled());
    await act(async () => {});
    act(() => ended.cb?.(30));
    await waitFor(() => expect(backup).toHaveBeenCalledWith("Elden Ring"));
    act(() => ended.cb?.(31));
    await waitFor(() => expect(emu).toHaveBeenCalledWith("duckstation"));
  });
});
