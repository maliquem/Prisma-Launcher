import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../data/api", () => ({
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
  prismaStatus: vi.fn(async () => ({ installed: true, connected: true, appVersion: "1.2", caps: [], protocolMismatch: false })),
  listGames: vi.fn(async () => []),
  refreshAchievements: vi.fn(async () => {}),
  sessionsList: vi.fn(async () => []),
  saveCsv: vi.fn(async () => "C:\\Documentos\\Prisma Launcher\\sessoes.csv"),
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { ToastProvider } from "../../ui/Toast";
import { FocusProvider } from "../focus/Focus";
import { setSavesProvider } from "../../data/saves";
import { sampleSaves } from "../../test/savesSample";
import { Settings } from "./Settings";

const row = (label: string) => screen.getByText(label).closest<HTMLElement>("[data-f]")!;

function mount(onBack = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <FocusProvider>
          <Settings onBack={onBack} />
        </FocusProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { onBack };
}

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
});

describe("Settings (tela cheia)", () => {
  test("mudar o idioma grava 'lang'", async () => {
    mount();
    fireEvent.click(row("Idioma"));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("lang", "en"));
    setLang("pt-BR");
  });

  test("abrir em tela cheia grava ui.start_fullscreen", async () => {
    mount();
    fireEvent.click(row("Ao abrir o launcher"));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.start_fullscreen", "1"));
  });

  test("bloquear anúncios no navegador (ligado por padrão) grava browser.adblock", async () => {
    mount();
    fireEvent.click(row("Bloquear anúncios no navegador"));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("browser.adblock", "false"));
  });

  test("exportar sessões de todos grava em Documentos e avisa o caminho", async () => {
    mount();
    // A linha só age quando a biblioteca chega.
    const label = "Exportar sessões de todos os jogos";
    await waitFor(() => expect(row(label)).not.toHaveAttribute("aria-disabled"));
    fireEvent.click(row(label));
    expect(await screen.findByText(/Sessões exportadas: C:/)).toBeInTheDocument();
    expect(vi.mocked(api.saveCsv).mock.calls[0]).toEqual([
      expect.stringMatching(/^sessoes-prisma-.*\.csv$/),
      expect.any(String),
    ]);
  });

  test("Saves: slots, sincronizar e Steam Cloud gravam na configuração", async () => {
    const p = sampleSaves({ delay: 0 });
    setSavesProvider(p);
    const setConfig = vi.spyOn(p, "setConfig");
    mount();
    const slots = "Slots por jogo";
    await screen.findByText(slots);
    fireEvent.click(row(slots));
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ keepDefault: 15 }));
    fireEvent.click(row("Sincronizar antes de abrir o jogo"));
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ syncBeforeLaunch: false }));
    fireEvent.click(row("Steam Cloud nos jogos da Steam"));
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ steamMode: "launcherOnly" }));
    // De volta a junto: o Steam Cloud religa e a gaveta diz o que a nuvem traz de volta.
    fireEvent.click(row("Steam Cloud nos jogos da Steam"));
    expect((await screen.findByTestId("tv-steamback")).textContent).toMatch(/Elden Ring: save_r0\.sav/);
  });

  test("Saves: slots fora da volta (12, do desktop) seguem para o próximo maior", async () => {
    const p = sampleSaves({ delay: 0 });
    await p.setConfig({ keepDefault: 12 });
    setSavesProvider(p);
    const setConfig = vi.spyOn(p, "setConfig");
    mount();
    await screen.findByText("Slots por jogo");
    fireEvent.click(row("Slots por jogo"));
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ keepDefault: 15 }));
  });

  test("Saves: o nome deste PC vem do teclado na tela", async () => {
    const p = sampleSaves({ delay: 0 });
    setSavesProvider(p);
    const pc = (await p.overview()).config.pc;
    const setConfig = vi.spyOn(p, "setConfig");
    mount();
    await screen.findByText("Nome deste PC");
    fireEvent.click(row("Nome deste PC"));
    await waitFor(() => expect(document.querySelector(".tv-kb")).not.toBeNull());
    fireEvent.click(screen.getByText("A", { selector: ".tv-kb button" }));
    fireEvent.click(screen.getByText("OK", { selector: ".tv-kb button" }));
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ pc: `${pc}a` }));
    expect(document.querySelector(".tv-kb")).toBeNull();
  });

  test("Saves sem Prisma: uma linha só, que explica", async () => {
    setSavesProvider(sampleSaves({ delay: 0, bridge: "noPrisma" }));
    mount();
    expect(await screen.findByText("O backup de saves é feito pelo Prisma")).toBeInTheDocument();
    expect(screen.queryByText("Slots por jogo")).toBeNull();
  });

  test("chaves de API mandam para o desktop", () => {
    mount();
    expect(screen.getAllByText("Abra no desktop").length).toBeGreaterThan(0);
  });
});
