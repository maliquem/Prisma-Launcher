import { fireEvent, render, screen } from "@testing-library/react";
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

import { setLang } from "../../data/i18n";
import type { SaveGame, SavesOverview } from "../../data/saves";
import { PickGameDialog } from "./dialogs";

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
