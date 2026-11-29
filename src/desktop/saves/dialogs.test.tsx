import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, test, vi } from "vitest";
import type { GameSummary } from "../../data/types";

let pcgw: { isLoading: boolean; data?: unknown } = { isLoading: true };
vi.mock("../../data/queries", async (orig) => ({
  ...(await orig<typeof import("../../data/queries")>()),
  usePcgw: () => pcgw,
}));
vi.mock("../LibraryContext", () => ({
  useLibrary: () => ({ games: [{ id: 9, name: "Hades", source: "steam", platforms: [] } as unknown as GameSummary], isLoading: false }),
}));

import { setLang, t } from "../../data/i18n";
import type { SaveGame, SavesOverview } from "../../data/saves";
import { PickGameDialog, steamBackGames, steamBackText } from "./dialogs";
import { SlotsInput, stateFromText } from "./parts";

beforeEach(() => setLang("pt-BR"));

function mount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PickGameDialog overview={{ games: [] } as unknown as SavesOverview} onClose={() => {}} onPick={() => {}} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Hades" }));
  return screen.getByRole("button", { name: "Continuar" });
}

test("Continuar espera o PCGamingWiki responder", () => {
  pcgw = { isLoading: true };
  expect(mount()).toBeDisabled();
});

test("com a resposta, Continuar libera (mesmo sem pasta)", () => {
  pcgw = { isLoading: false, data: { data: { saves: [] } } };
  expect(mount()).toBeEnabled();
});

test("desligar jogo da Steam com o Steam Cloud desligado e a Steam aberta avisa que a nuvem religa depois", async () => {
  const { offDoneText } = await import("./parts");
  const { t } = await import("../../data/i18n");
  const g = { name: "Hades II", source: "Steam", steamMode: "launcherOnly", steamCloudOffAt: 1 } as unknown as SaveGame;
  const config = { steamMode: "together" } as SavesOverview["config"];
  expect(offDoneText(g, { config, steamRunning: true }, t)).toMatch(/Steam Cloud religa/);
  expect(offDoneText(g, { config, steamRunning: false }, t)).not.toMatch(/Steam Cloud/);
  expect(offDoneText({ ...g, source: "GOG", steamMode: null, steamCloudOffAt: null }, { config, steamRunning: true }, t)).not.toMatch(/Steam Cloud/);
});

test("o seletor de slots junta os cliques num pedido só, para nos limites e grava ao sair", () => {
  vi.useFakeTimers();
  try {
    const commit = vi.fn();
    const { rerender, unmount } = render(<SlotsInput value={998} onCommit={commit} aria-label="Slots" />);
    const more = screen.getByRole("button", { name: "Mais slots" });
    fireEvent.click(more);
    fireEvent.click(more);
    expect(screen.getByRole("status").textContent).toBe("1000");
    expect(more).toBeDisabled();
    expect(commit).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(600));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(1000);

    rerender(<SlotsInput value={1000} onCommit={commit} aria-label="Slots" />);
    fireEvent.click(screen.getByRole("button", { name: "Menos slots" }));
    unmount();
    expect(commit).toHaveBeenLastCalledWith(999);
  } finally {
    vi.useRealTimers();
  }
});

test("aviso de versão do save state: só com versões conhecidas e diferentes", () => {
  const e = { name: "DuckStation", version: "0.1-7400", states: true, stateFrom: { pc: "NOTEBOOK", version: "0.1-7390" } };
  expect(stateFromText(e, t)).toMatch(/NOTEBOOK.*0\.1-7390.*0\.1-7400/);
  expect(stateFromText({ ...e, stateFrom: { pc: "NOTEBOOK", version: "0.1-7400" } }, t)).toBeNull();
  expect(stateFromText({ ...e, stateFrom: { pc: "NOTEBOOK", version: "" } }, t)).toBeNull();
  expect(stateFromText({ ...e, states: false }, t)).toBeNull();
});

test("steamBack: o jogo sai do último \": \" e a lista corta em três", () => {
  expect(steamBackGames(["Hollow Knight: Silksong: user1.dat", "Hades: a.sav", "Hades: b.sav"], null)).toEqual(["Hollow Knight: Silksong", "Hades"]);
  expect(steamBackGames(["a.sav"], "Hades")).toEqual(["Hades"]);
  expect(steamBackText(["a", "b", "c", "d", "e"], t)).toBe("a, b, c e mais 2");
  expect(steamBackText(["a"], t)).toBe("a");
});
