import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetActivity, setRefreshing } from "../../data/activity";
import { setLang } from "../../data/i18n";

const store = new Map<string, string>();
let autostart = { enabled: false, minimized: false };

vi.mock("../../data/api", () => ({
  listGames: vi.fn(async () => []),
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
  setSetting: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
  refreshAchievements: vi.fn(async () => {}),
  getAutostart: vi.fn(async () => autostart),
  setAutostart: vi.fn(async (s: { enabled: boolean; minimized: boolean }) => {
    autostart = s;
  }),
}));

import * as api from "../../data/api";
import { ToastProvider } from "../../ui/Toast";
import Welcome from "./Welcome";

function renderWelcome() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <Welcome />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const go = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  store.clear();
  autostart = { enabled: false, minimized: false };
  vi.clearAllMocks();
  resetActivity();
  setLang("pt-BR");
});

describe("Welcome", () => {
  it("idioma troca a tela na hora e grava", async () => {
    renderWelcome();
    fireEvent.click(screen.getByRole("radio", { name: /English/ }));
    await waitFor(() => expect(store.get("lang")).toBe("en"));
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
  });

  it("comportamento grava cada escolha", async () => {
    renderWelcome();
    go("Comportamento");
    fireEvent.click(await screen.findByRole("checkbox", { name: /Abrir com o Windows/ }));
    await waitFor(() => expect(api.setAutostart).toHaveBeenCalledWith({ enabled: true, minimized: false }));
    fireEvent.click(screen.getByRole("checkbox", { name: /atualizações automaticamente/ }));
    await waitFor(() => expect(store.get("updates.auto_check")).toBe("false"));
    fireEvent.click(screen.getByRole("radio", { name: /Tela cheia/i }));
    await waitFor(() => expect(store.get("ui.start_fullscreen")).toBe("1"));
  });

  it("conquistas esperam o scan das lojas terminar", async () => {
    setRefreshing(true);
    renderWelcome();
    go("Conquistas");
    go("Importar as conquistas agora");
    expect(screen.getByRole("button", { name: "Conquistas na fila" })).toBeDisabled();
    expect(api.refreshAchievements).not.toHaveBeenCalled();
    setRefreshing(false);
    expect(api.refreshAchievements).toHaveBeenCalledWith(null);
  });

  it("pular tudo marca a boas-vindas como feita", async () => {
    renderWelcome();
    go("Pular tudo");
    await waitFor(() => expect(store.get("welcome.done")).toBe("true"));
  });

  it("continuar e voltar andam pelos passos", () => {
    renderWelcome();
    go("Continuar");
    expect(screen.getByRole("button", { name: "Comportamento" })).toHaveAttribute("aria-current", "step");
    go("Voltar");
    expect(screen.getByRole("button", { name: "Idioma" })).toHaveAttribute("aria-current", "step");
  });
});
