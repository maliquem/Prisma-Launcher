import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetActivity, setRefreshing } from "../../data/activity";
import { setLang } from "../../data/i18n";

const store = new Map<string, string>();
let autostart = { enabled: false, minimized: false };
let prisma = { installed: false, connected: false, appVersion: null as string | null, caps: [] as string[] };
let outcome: unknown = { kind: "opened", version: "1.4.0" };

vi.mock("../../data/api", () => ({
  listGames: vi.fn(async () => []),
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
  setSetting: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
  refreshAchievements: vi.fn(async () => {}),
  refreshLibrary: vi.fn(async () => {}),
  prismaStatus: vi.fn(async () => prisma),
  downloadPrisma: vi.fn(async () => outcome),
  openExternal: vi.fn(async () => {}),
  hasCredential: vi.fn(async (key: string) => key === "steamgriddb.key"),
  detectStores: vi.fn(async () => ({
    steam: {
      accounts: [
        { id: 10, name: "Ana" },
        { id: 20, name: "Bia" },
      ],
      active: 20,
    },
    epic: true,
    gog: false,
    xbox: false,
  })),
  storeStatus: vi.fn(async () => [
    { store: "steam", connected: true, account: null, login: false },
    { store: "epic", connected: false, account: null, login: true },
    { store: "gog", connected: false, account: null, login: true },
  ]),
  storeLogin: vi.fn(async () => null),
  storeLogout: vi.fn(async () => {}),
  refreshStores: vi.fn(async () => {}),
  hltbStatus: vi.fn(async () => ({ enabled: false, user: null, queued: 0, state: "ok" })),
  hltbSetEnabled: vi.fn(async () => {}),
  backloggdStatus: vi.fn(async () => ({ enabled: false, signedIn: false, queued: 0, state: "ok" })),
  backloggdSetEnabled: vi.fn(async () => {}),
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
  prisma = { installed: false, connected: false, appVersion: null, caps: [] };
  outcome = { kind: "opened", version: "1.4.0" };
  vi.clearAllMocks();
  vi.mocked(api.listGames).mockResolvedValue([]);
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
    expect(screen.getByRole("button", { name: "Prisma" })).toHaveAttribute("aria-current", "step");
    go("Voltar");
    expect(screen.getByRole("button", { name: "Idioma" })).toHaveAttribute("aria-current", "step");
  });

  it("Prisma instalado mostra a versão", async () => {
    prisma = { installed: true, connected: true, appVersion: "1.3.2", caps: [] };
    renderWelcome();
    go("Prisma");
    expect(await screen.findByTestId("prisma-installed")).toHaveTextContent("1.3.2");
    expect(screen.queryByRole("button", { name: "Baixar e abrir o Prisma" })).toBeNull();
  });

  it("Prisma: baixar e abrir mostra o aviso da instalação", async () => {
    renderWelcome();
    go("Prisma");
    fireEvent.click(await screen.findByRole("button", { name: "Baixar e abrir o Prisma" }));
    expect(await screen.findByText(/Siga a instalação/)).toHaveAttribute("role", "status");
    expect(screen.queryByRole("button", { name: /página de versões/ })).toBeNull();
  });

  it("Prisma: assinatura errada avisa e oferece a página de versões", async () => {
    outcome = { kind: "badSignature" };
    renderWelcome();
    go("Prisma");
    fireEvent.click(await screen.findByRole("button", { name: "Baixar e abrir o Prisma" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("assinatura");
    go("Abrir a página de versões do Prisma");
    expect(api.openExternal).toHaveBeenCalledWith("https://github.com/maliquem/Prisma/releases");
  });

  it("lojas: começa o scan uma vez e mostra a conta ativa da Steam", async () => {
    renderWelcome();
    go("Lojas");
    const found = await screen.findByTestId("stores-found");
    expect(found).toHaveTextContent("Steam: achada (2 contas)");
    expect(found).toHaveTextContent("conta Bia");
    expect(found).toHaveTextContent("Epic: achada");
    expect(found).toHaveTextContent("GOG Galaxy: não achada");
    expect(found).toHaveTextContent("App Xbox: não achado");
    expect(api.refreshLibrary).toHaveBeenCalledTimes(1);
  });

  it("lojas: login e a escolha de todos ou só os instalados ficam no passo", async () => {
    renderWelcome();
    go("Lojas");
    const epic = await screen.findByRole("radiogroup", { name: "Epic Games: quais jogos entram na biblioteca" });
    expect(await screen.findAllByRole("button", { name: "Entrar" })).toHaveLength(2);
    fireEvent.click(within(epic).getByRole("radio", { name: "Só os instalados" }));
    await waitFor(() => expect(store.get("stores.scope.epic")).toBe("installed"));
    expect(screen.queryByRole("button", { name: "Atualizar agora" })).toBeNull();
  });

  it("serviços: HowLongToBeat e Backloggd ligam ali mesmo e o PCGamingWiki só é explicado", async () => {
    renderWelcome();
    go("Serviços");
    fireEvent.click(await screen.findByRole("checkbox", { name: /HowLongToBeat|How Long to Beat/ }));
    await waitFor(() => expect(api.hltbSetEnabled).toHaveBeenCalledWith(true));
    expect(screen.getByRole("checkbox", { name: /Backloggd/ })).toBeInTheDocument();
    expect(screen.getByText(/PCGamingWiki: não tem chave nem conta/)).toBeInTheDocument();
  });

  it("resumo conta jogos e chaves; ir para a biblioteca termina", async () => {
    vi.mocked(api.listGames).mockResolvedValue([
      { source: "steam" },
      { source: "steam" },
      { source: "manual" },
    ] as never);
    renderWelcome();
    go("Resumo");
    const summary = screen.getByTestId("summary");
    await waitFor(() => expect(summary).toHaveTextContent("Steam: 2 jogos"));
    expect(summary).toHaveTextContent("Avulsos: 1 jogo");
    await waitFor(() => expect(summary).toHaveTextContent("Chaves de API gravadas: 1 de 6"));
    go("Ir para a biblioteca");
    await waitFor(() => expect(store.get("welcome.done")).toBe("true"));
  });
});
