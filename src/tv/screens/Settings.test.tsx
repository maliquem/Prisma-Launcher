import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../data/api", () => ({
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
  prismaStatus: vi.fn(async () => ({ installed: true, connected: true, appVersion: "1.2", caps: [] })),
  listGames: vi.fn(async () => []),
  refreshAchievements: vi.fn(async () => {}),
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { ToastProvider } from "../../ui/Toast";
import { FocusProvider } from "../focus/Focus";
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

  test("chaves de API mandam para o desktop", () => {
    mount();
    expect(screen.getAllByText("Abra no desktop").length).toBeGreaterThan(0);
  });
});
