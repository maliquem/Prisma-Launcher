import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getLang, setLang } from "../../data/i18n";
import { resetActivity, updateActivity } from "../../data/activity";
import type { PrismaStatus, StoreStatus } from "../../data/types";

const store = new Map<string, string>();
const creds = new Set<string>();
let prisma: PrismaStatus;
let refreshGate: Promise<void> | null;
let autostart = { enabled: false, minimized: false };
let stores: StoreStatus[] = [];

vi.mock("../../data/api", () => ({
  ignoredGames: vi.fn(async () => []),
  hltbStatus: vi.fn(async () => ({ enabled: false, user: null, queued: 0, state: "ok" })),
  hltbGame: vi.fn(async () => null),
  hltbSetEnabled: vi.fn(async () => {}),
  hltbLogin: vi.fn(async () => {}),
  hltbLogout: vi.fn(async () => {}),
  hltbClear: vi.fn(async () => {}),
  hltbFlush: vi.fn(async () => ({ enabled: false, user: null, queued: 0, state: "ok" })),
  backloggdStatus: vi.fn(async () => ({ enabled: false, signedIn: false, queued: 0, state: "ok" })),
  backloggdGame: vi.fn(async () => null),
  backloggdSetEnabled: vi.fn(async () => {}),
  backloggdLogin: vi.fn(async () => {}),
  backloggdLogout: vi.fn(async () => {}),
  backloggdClear: vi.fn(async () => {}),
  backloggdFlush: vi.fn(async () => ({ enabled: false, signedIn: false, queued: 0, state: "ok" })),
  backloggdMark: vi.fn(async () => {}),
  openBackloggdPage: vi.fn(async () => {}),
  openHltbPage: vi.fn(async () => {}),
  listGames: vi.fn(async () => []),
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
  setSetting: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
  hasCredential: vi.fn(async (key: string) => creds.has(key)),
  setCredential: vi.fn(async (key: string) => {
    creds.add(key);
  }),
  clearCredential: vi.fn(async (key: string) => {
    creds.delete(key);
  }),
  refreshLibrary: vi.fn(async () => {
    await refreshGate;
  }),
  refreshAchievements: vi.fn(async () => {
    await refreshGate;
  }),
  prismaStatus: vi.fn(async () => prisma),
  raStatus: vi.fn(async () => ({ user: "ana", points: 1234, consoles: 52 })),
  prismaLearnMore: vi.fn(async () => {}),
  pickFolder: vi.fn(async () => "D:/Capturas"),
  storeStatus: vi.fn(async () => stores),
  storeLogin: vi.fn(async (store: string) => {
    stores = stores.map((x) => (x.store === store ? { ...x, connected: true, account: "Maria" } : x));
    return stores.find((x) => x.store === store) ?? null;
  }),
  storeLogout: vi.fn(async (store: string) => {
    stores = stores.map((x) => (x.store === store ? { ...x, connected: false, account: null } : x));
  }),
  refreshStores: vi.fn(async () => {}),
  getAutostart: vi.fn(async () => autostart),
  installMode: vi.fn(async () => ({
    mode: "install",
    installed: true,
    dataDir: "C:\dados",
    mediaDir: "C:\dados\media",
    mediaAppdata: "C:\dados\media",
    mediaLauncher: "D:\launcher\data\media",
    errors: [],
  })),
  mediaSpace: vi.fn(async () => ({ free: 100, used: { bytes: 10, games: 1 } })),
  metadataScopeCounts: vi.fn(async () => ({ all: 10, installed: 4 })),
  setAutostart: vi.fn(async (s: { enabled: boolean; minimized: boolean }) => {
    autostart = s;
  }),
}));

import * as api from "../../data/api";
import { useAppearance } from "../../data/settings";
import { ToastProvider } from "../../ui/Toast";
import SettingsPage from "./SettingsPage";

function Harness({ onBack = () => {} }: { onBack?: () => void }) {
  useAppearance();
  return <SettingsPage onBack={onBack} />;
}

function renderPage(onBack?: () => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <Harness onBack={onBack} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const root = () => document.documentElement;

beforeEach(() => {
  setLang("pt-BR");
  store.clear();
  store.set("lang", "pt-BR");
  creds.clear();
  stores = [
    { store: "steam", connected: true, account: null, login: false },
    { store: "epic", connected: false, account: null, login: true },
    { store: "gog", connected: false, account: null, login: true },
  ];
  resetActivity();
  refreshGate = null;
  prisma = { installed: true, connected: true, appVersion: "0.14", caps: ["meter", "replay"], protocolMismatch: false };
  root().removeAttribute("data-theme");
  root().removeAttribute("style");
  for (const f of Object.values(api)) if (vi.isMockFunction(f)) f.mockClear();
});

describe("Lojas", () => {
  it("Entrar abre o login da loja e passa a mostrar a conta; Sair desconecta", async () => {
    renderPage();
    const epic = (await screen.findByText("Epic Games")).closest(".set-opt") as HTMLElement;
    expect(within(epic).getByText("Não conectada")).toBeInTheDocument();
    fireEvent.click(within(epic).getByRole("button", { name: "Entrar" }));
    await waitFor(() => expect(api.storeLogin).toHaveBeenCalledWith("epic"));
    await waitFor(() => expect(within(epic).getByText("Conectada como Maria")).toBeInTheDocument());
    fireEvent.click(within(epic).getByRole("button", { name: "Sair" }));
    await waitFor(() => expect(api.storeLogout).toHaveBeenCalledWith("epic"));
    await waitFor(() => expect(within(epic).getByText("Não conectada")).toBeInTheDocument());
  });

  it("cada loja escolhe todos os jogos ou só os instalados; voltar para todos busca de novo", async () => {
    renderPage();
    const group = await screen.findByRole("radiogroup", { name: "Steam: quais jogos entram na biblioteca" });
    const radio = (name: string) => within(group).getByRole("radio", { name });
    expect(radio("Todos os jogos da conta")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(radio("Só os instalados"));
    await waitFor(() => expect(store.get("stores.scope.steam")).toBe("installed"));
    await waitFor(() => expect(radio("Só os instalados")).toHaveAttribute("aria-checked", "true"));
    expect(api.refreshStores).not.toHaveBeenCalled();
    fireEvent.click(radio("Todos os jogos da conta"));
    await waitFor(() => expect(api.refreshStores).toHaveBeenCalledTimes(1));
    expect(store.get("stores.scope.steam")).toBe("all");
  });

  it("Atualizar agora chama o núcleo, e o erro de uma loja aparece nela", async () => {
    renderPage();
    const btn = await screen.findByRole("button", { name: "Atualizar agora" });
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    await waitFor(() => expect(api.refreshStores).toHaveBeenCalled());
    act(() => updateActivity((a) => ({ ...a, storeFailures: { epic: "session_expired" } })));
    const epic = screen.getByText("Epic Games").closest(".set-opt") as HTMLElement;
    expect(within(epic).getByRole("alert")).toHaveTextContent("A sessão da loja venceu");
  });

  it("sem loja conectada o botão de atualizar fica desligado", async () => {
    stores = stores.map((x) => ({ ...x, connected: false }));
    renderPage();
    expect(await screen.findByRole("button", { name: "Atualizar agora" })).toBeDisabled();
  });
});

describe("Aparência", () => {
  it("abrir com o Windows liga, e só então o escondido na bandeja", async () => {
    autostart = { enabled: false, minimized: false };
    renderPage();
    const on = await screen.findByRole("checkbox", { name: "Abrir com o Windows" });
    const hidden = screen.getByRole("checkbox", { name: "Abrir escondido na bandeja" });
    expect(hidden).toBeDisabled();
    fireEvent.click(on);
    await waitFor(() => expect(autostart).toEqual({ enabled: true, minimized: false }));
    expect(hidden).toBeEnabled();
    fireEvent.click(hidden);
    await waitFor(() => expect(autostart).toEqual({ enabled: true, minimized: true }));
  });

  it("pasta extra de capturas: Escolher grava o caminho e Limpar apaga", async () => {
    renderPage();
    expect(await screen.findByTestId("captures-folder")).toHaveTextContent("Nenhuma");
    expect(screen.queryByRole("button", { name: "Limpar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Escolher" }));
    await waitFor(() => expect(store.get("captures.extra_dir")).toBe("D:/Capturas"));
    expect(screen.getByTestId("captures-folder")).toHaveTextContent("D:/Capturas");
    fireEvent.click(screen.getByRole("button", { name: "Limpar" }));
    await waitFor(() => expect(store.get("captures.extra_dir")).toBe(""));
    expect(screen.getByTestId("captures-folder")).toHaveTextContent("Nenhuma");
  });

  it("reabre a boas-vindas e grava a busca automática de atualizações", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Abrir a tela de boas-vindas" }));
    await waitFor(() => expect(store.get("welcome.done")).toBe("false"));
    fireEvent.click(screen.getByRole("checkbox", { name: /atualizações automaticamente/ }));
    await waitFor(() => expect(store.get("updates.auto_check")).toBe("false"));
  });

  it("o bloqueador de anúncios do navegador começa ligado e grava browser.adblock", async () => {
    renderPage();
    const box = await screen.findByRole("checkbox", { name: /Bloquear anúncios no navegador/ });
    expect(box).toBeChecked();
    fireEvent.click(box);
    await waitFor(() => expect(store.get("browser.adblock")).toBe("false"));
  });

  it("o tema grava ui.theme e aplica na hora", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("radio", { name: "Escuro" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.theme", "dark"));
    expect(root().getAttribute("data-theme")).toBe("dark");
    expect(screen.getByRole("radio", { name: "Escuro" })).toHaveAttribute("aria-checked", "true");
  });

  it("tema, paleta e modo de cor usam Segmented", async () => {
    renderPage();
    const theme = await screen.findByRole("radiogroup", { name: "Tema" });
    expect(within(theme).getByRole("radio", { name: "Sistema" })).toHaveAttribute("aria-checked", "true");
    const tone = screen.getByRole("radiogroup", { name: "Tom dos neutros" });
    expect(within(tone).getAllByRole("radio").length).toBeGreaterThan(1);
    const mode = screen.getByRole("radiogroup", { name: "Cor do jogo" });
    expect(within(mode).getByRole("radio", { checked: true })).toBeInTheDocument();
  });

  it("as amostras de paleta são botões com aria-pressed", async () => {
    renderPage();
    const azul = await screen.findByRole("button", { name: /^Azul$/ });
    expect(azul).toHaveAttribute("aria-pressed", "false");
    expect(azul).toHaveClass("set-swatch");
    fireEvent.click(azul);
    await waitFor(() => expect(azul).toHaveAttribute("aria-pressed", "true"));
    expect(screen.getByRole("button", { name: "Personalizada" })).toHaveAttribute("aria-pressed", "false");
  });

  it("a paleta grava ui.palette e muda as variáveis", async () => {
    renderPage();
    await screen.findByRole("button", { name: /^Azul$/ });
    fireEvent.click(screen.getByRole("button", { name: /^Azul$/ }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.palette", "azul"));
    await waitFor(() =>
      expect(root().style.getPropertyValue("--secondary")).toBe("#0c8781"),
    );
  });

  it("personalizada grava a paleta e as três cores; trocar uma cor grava a chave certa", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Personalizada" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.palette", "custom"));
    for (const k of ["ui.primary", "ui.secondary", "ui.tertiary"]) {
      expect(api.setSetting).toHaveBeenCalledWith(k, expect.stringMatching(/^#[0-9a-f]{6}$/));
    }
    const input = await screen.findByLabelText("Cor primária");
    expect(input).toHaveAttribute("type", "color");
    fireEvent.change(input, { target: { value: "#123456" } });
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.primary", "#123456"));
  });

  it("arrastar o seletor de cor pré-visualiza ao vivo e grava uma vez só, ao soltar", async () => {
    store.set("ui.theme", "dark");
    store.set("ui.palette", "custom");
    store.set("ui.primary", "#ff5a1f");
    store.set("ui.secondary", "#2fb8a6");
    store.set("ui.tertiary", "#f2c14e");
    renderPage();
    const input = (await screen.findByLabelText("Cor primária")) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("#ff5a1f"));
    for (const v of ["#aa0000", "#bb1111", "#cc2222"]) {
      fireEvent.input(input, { target: { value: v } });
    }
    expect(api.setSetting).not.toHaveBeenCalled();
    // Prévia ao vivo: a última cor do arrasto já vale na interface.
    await waitFor(() => expect(screen.getByText("#cc2222")).toBeInTheDocument());
    await waitFor(() => expect(root().style.getPropertyValue("--primary")).not.toBe(""));
    const during = root().style.getPropertyValue("--primary");

    fireEvent.change(input, { target: { value: "#cc2222" } });
    fireEvent.blur(input);
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledTimes(1));
    expect(api.setSetting).toHaveBeenCalledWith("ui.primary", "#cc2222");
    expect(root().style.getPropertyValue("--primary")).toBe(during);
  });

  it("seletor que perde o foco no meio do arrasto grava a última cor", async () => {
    store.set("ui.palette", "custom");
    store.set("ui.primary", "#ff5a1f");
    renderPage();
    const input = (await screen.findByLabelText("Cor primária")) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("#ff5a1f"));
    fireEvent.input(input, { target: { value: "#00aa00" } });
    fireEvent.input(input, { target: { value: "#00bb00" } });
    fireEvent.blur(input);
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledTimes(1));
    expect(api.setSetting).toHaveBeenCalledWith("ui.primary", "#00bb00");
  });

  it("cor personalizada sem contraste mostra a versão ajustada; com contraste, não", async () => {
    store.set("ui.theme", "dark");
    store.set("ui.palette", "custom");
    store.set("ui.primary", "#101010");
    store.set("ui.secondary", "#ffffff");
    store.set("ui.tertiary", "#f2c14e");
    renderPage();
    const adj = await screen.findByTestId("adjusted-primary");
    expect(adj).toHaveTextContent(/Ajustada para o contraste: #[0-9a-f]{6}/i);
    expect(screen.queryByTestId("adjusted-secondary")).toBeNull();
    expect(screen.queryByTestId("adjusted-tertiary")).toBeNull();
  });

  it("tom dos neutros e cor do jogo gravam as chaves", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("radio", { name: "Quente" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.neutral_tone", "warm"));
    await waitFor(() => expect(root().style.getPropertyValue("--bg")).not.toBe(""));
    fireEvent.click(screen.getByRole("radio", { name: "A paleta do jogo" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.color_mode", "game"));
  });
});

describe("Aparência: barras coloridas", () => {
  it("a opção fica desativada com Minha paleta", async () => {
    renderPage();
    const box = await screen.findByRole("checkbox", { name: /barras/ });
    expect(box).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "A paleta do jogo" }));
    await waitFor(() => expect(box).toBeEnabled());
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.color_chrome", "true"));
  });
});

describe("Chaves de API", () => {
  const KEYS = ["steamgriddb.key", "igdb.client_id", "igdb.client_secret", "steam.web_api_key"];

  it("mostra só salva ou não salva e nunca o valor", async () => {
    creds.add("steamgriddb.key");
    renderPage();
    const row = await screen.findByTestId("key-steamgriddb.key");
    await waitFor(() => expect(within(row).getByText("Salva")).toBeInTheDocument());
    expect(within(row).getByPlaceholderText("Cole a chave aqui")).toHaveValue("");
    expect(within(screen.getByTestId("key-igdb.client_id")).getByText("Não salva")).toBeInTheDocument();
    for (const k of KEYS) expect(api.hasCredential).toHaveBeenCalledWith(k);
    expect(api.setCredential).not.toHaveBeenCalled();
  });

  it("campos de senha, sem autocompletar, com o passo a passo", async () => {
    renderPage();
    for (const k of KEYS) {
      const row = await screen.findByTestId(`key-${k}`);
      const input = row.querySelector("input") as HTMLInputElement;
      expect(input).toHaveAttribute("type", "password");
      expect(input).toHaveAttribute("autocomplete", "off");
      expect(within(row).getByText(/Como obter/)).toBeInTheDocument();
    }
    expect(screen.getAllByText(/dev\.twitch\.tv\/console/, { selector: "p" })).toHaveLength(2);
    expect(document.querySelector("a[href]")).toBeNull();
  });

  it("salvar chama setCredential com o valor, limpa o campo e passa a mostrar SALVA", async () => {
    renderPage();
    const row = await screen.findByTestId("key-igdb.client_secret");
    const input = within(row).getByPlaceholderText("Cole a chave aqui");
    fireEvent.change(input, { target: { value: " segredo " } });
    fireEvent.click(within(row).getByRole("button", { name: /^Salvar/ }));
    await waitFor(() =>
      expect(api.setCredential).toHaveBeenCalledWith("igdb.client_secret", "segredo"),
    );
    await waitFor(() => expect(input).toHaveValue(""));
    await waitFor(() => expect(within(row).getByText("Salva")).toBeInTheDocument());
  });

  it("enquanto o cofre responde mostra VERIFICANDO, não NÃO SALVA", async () => {
    const answers: ((v: boolean) => void)[] = [];
    vi.mocked(api.hasCredential).mockImplementation(
      () => new Promise<boolean>((r) => answers.push(r)),
    );
    renderPage();
    const row = await screen.findByTestId("key-igdb.client_id");
    expect(within(row).getByText("Verificando…")).toBeInTheDocument();
    expect(within(row).queryByText("Não salva")).toBeNull();
    expect(within(row).queryByRole("button", { name: /^Remover/ })).toBeNull();
    vi.mocked(api.hasCredential).mockImplementation(async (key: string) => creds.has(key));
    await act(async () => answers.forEach((a) => a(false)));
    await waitFor(() => expect(within(row).getByText("Não salva")).toBeInTheDocument());
  });

  it("falha do cofre mostra o erro junto do item, com REMOVER e tentar de novo", async () => {
    vi.mocked(api.hasCredential).mockImplementation(async (key: string) => {
      if (key === "igdb.client_id") throw { code: "credentials", params: {} };
      return creds.has(key);
    });
    renderPage();
    const row = await screen.findByTestId("key-igdb.client_id");
    const state = await within(row).findByRole("alert");
    expect(state).toHaveAttribute("data-state", "error");
    expect(state).toHaveTextContent("Erro ao acessar as credenciais guardadas.");
    expect(within(row).queryByText("Não salva")).toBeNull();
    expect(within(row).getByRole("button", { name: /^Remover/ })).toBeInTheDocument();
    // As outras linhas seguem normais.
    expect(within(screen.getByTestId("key-steamgriddb.key")).getByText("Não salva")).toBeInTheDocument();

    vi.mocked(api.hasCredential).mockImplementation(async (key: string) => creds.has(key));
    fireEvent.click(within(row).getByRole("button", { name: /^Tentar de novo/ }));
    await waitFor(() => expect(within(row).getByText("Não salva")).toBeInTheDocument());
  });

  it("Testar do RetroAchievements: conectado, sem chave, chave recusada e sem rede", async () => {
    renderPage();
    const row = await screen.findByTestId("ra-test");
    const test = within(row).getByRole("button", { name: "Testar" });
    fireEvent.click(test);
    expect(await within(row).findByText(/Conectado como ana/)).toBeInTheDocument();
    const fails: [string, string][] = [
      ["credentials", "Salve o usuário e a chave"],
      ["invalid_argument", "Confira o usuário e a chave"],
      ["io", "Confira a conexão"],
    ];
    for (const [code, text] of fails) {
      vi.mocked(api.raStatus).mockRejectedValueOnce({ code, params: {} });
      fireEvent.click(test);
      expect(await within(row).findByRole("alert")).toHaveTextContent(text);
    }
  });

  it("remover chama clearCredential", async () => {
    creds.add("steam.web_api_key");
    renderPage();
    const row = await screen.findByTestId("key-steam.web_api_key");
    fireEvent.click(await within(row).findByRole("button", { name: /^Remover/ }));
    // Pede confirmação antes; Cancelar não remove.
    const dialog = await screen.findByTestId("confirm-dialog");
    expect(api.clearCredential).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: /^Remover/ }));
    await waitFor(() => expect(api.clearCredential).toHaveBeenCalledWith("steam.web_api_key"));
    await waitFor(() => expect(within(row).getByText("Não salva")).toBeInTheDocument());
  });
});

describe("Biblioteca", () => {
  it("atualizar biblioteca fica ocupado e recusa segundo clique", async () => {
    let release!: () => void;
    refreshGate = new Promise<void>((r) => (release = r));
    renderPage();
    const btn = await screen.findByRole("button", { name: "Atualizar biblioteca" });
    fireEvent.click(btn);
    await waitFor(() => expect(api.refreshLibrary).toHaveBeenCalledTimes(1));
    const busy = await screen.findByRole("button", { name: "Atualizando" });
    expect(busy).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(busy);
    expect(api.refreshLibrary).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Atualizar biblioteca" })).toBeInTheDocument(),
    );
  });

  it("mostra o progresso real das fontes enquanto a atualização roda", async () => {
    renderPage();
    await screen.findByRole("button", { name: "Atualizar biblioteca" });
    act(() => updateActivity((s) => ({ ...s, refreshing: true, importing: ["steam"] })));
    expect(await screen.findByText("Atualizando: steam")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Atualizando" })).toHaveAttribute("aria-disabled", "true");
  });

  it("atualizar conquistas: ocupado até o comando voltar, depois avisa do segundo plano", async () => {
    let release!: () => void;
    refreshGate = new Promise<void>((r) => (release = r));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Atualizar conquistas" }));
    const busy = await screen.findByRole("button", { name: "Iniciando" });
    fireEvent.click(busy);
    expect(api.refreshAchievements).toHaveBeenCalledTimes(1);
    expect(api.refreshAchievements).toHaveBeenCalledWith(null);
    release();
    expect(await screen.findByText(/roda em segundo plano/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Atualizar conquistas" })).toBeInTheDocument();
  });

  it("o modo grava ui.library_mode", async () => {
    renderPage();
    const group = await screen.findByRole("radiogroup", { name: "Modo da biblioteca" });
    fireEvent.click(within(group).getByRole("radio", { name: "Detalhe" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.library_mode", "detail"));
  });

  it("não há opção de esconder a coluna de filtros", async () => {
    renderPage();
    await screen.findByRole("radiogroup", { name: "Modo da biblioteca" });
    expect(screen.queryByText(/filtros/i)).toBeNull();
  });
});

describe("Prisma e geral", () => {
  it("conectado mostra versão e capacidades", async () => {
    renderPage();
    expect(await screen.findByText("Conectado ao Prisma 0.14")).toBeInTheDocument();
    expect(screen.getByText("meter")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Conhecer o Prisma" })).toBeNull();
  });

  it("não instalado oferece Conhecer o Prisma", async () => {
    prisma = { installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Conhecer o Prisma" }));
    await waitFor(() => expect(api.prismaLearnMore).toHaveBeenCalled());
  });

  it("idioma grava lang e troca os textos sem reiniciar", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("radio", { name: "English" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("lang", "en"));
    expect(getLang()).toBe("en");
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "BACK" })).toBeInTheDocument();
  });

  it("a bandeja alterna tray.on_launch", async () => {
    renderPage();
    const box = await screen.findByRole("checkbox", { name: /bandeja/ });
    expect(box).toBeChecked();
    fireEvent.click(box);
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("tray.on_launch", "false"));
    await waitFor(() => expect(box).not.toBeChecked());
    fireEvent.click(box);
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("tray.on_launch", "true"));
  });

  it("ao fechar a janela: padrão Perguntar, grava window.on_close e volta a perguntar", async () => {
    renderPage();
    const ask = await screen.findByRole("radio", { name: "Perguntar" });
    expect(ask).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "Ir para a bandeja" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("window.on_close", "tray"));
    await waitFor(() => expect(ask).toHaveAttribute("aria-checked", "false"));
    fireEvent.click(screen.getByRole("radio", { name: "Fechar o launcher" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("window.on_close", "quit"));
    fireEvent.click(ask);
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("window.on_close", "ask"));
  });

  it("VOLTAR e Esc chamam onBack", async () => {
    const onBack = vi.fn();
    renderPage(onBack);
    fireEvent.click(await screen.findByRole("button", { name: "VOLTAR" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it("formato do relógio da tela cheia começa em 24h e grava fullscreen.clock_format", async () => {
    renderPage();
    const group = await screen.findByRole("radiogroup", { name: "Formato do relógio" });
    expect(within(group).getByRole("radio", { name: "24h" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(group).getByRole("radio", { name: "AM/PM" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("fullscreen.clock_format", "12h"));
    await waitFor(() => expect(within(group).getByRole("radio", { name: "AM/PM" })).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(within(group).getByRole("radio", { name: "24h" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("fullscreen.clock_format", "24h"));
  });
});

describe("Página única", () => {
  const navButtons = () => within(screen.getByRole("navigation", { name: /seções/i })).getAllByRole("button");

  it("nenhuma opção perdida: as sete categorias e uma opção de cada", async () => {
    renderPage();
    for (const name of ["Geral", "Aparência", "Biblioteca", "Emuladores", "Integrações", "Social", "Avançado"])
      expect(screen.getByRole("heading", { level: 2, name: new RegExp(name) })).toBeInTheDocument();
    expect(await screen.findByRole("radio", { name: "English" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /bandeja/ })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /atualizações automaticamente/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Atualizar biblioteca" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gerenciar emuladores" })).toBeInTheDocument();
    expect(await screen.findByText("Conectado ao Prisma 0.14")).toBeInTheDocument();
    expect(screen.getByTestId("key-steamgriddb.key")).toBeInTheDocument();
    expect(await screen.findByLabelText("Antes de iniciar")).toBeInTheDocument();
  });

  it("índice: setas, Home e End andam; clicar marca a categoria e leva o foco ao título", async () => {
    renderPage();
    const items = navButtons();
    expect(items).toHaveLength(8);
    expect(items[0]).toHaveAttribute("aria-current", "true");
    items[0].focus();
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(items[1], { key: "End" });
    expect(items[7]).toHaveFocus();
    fireEvent.keyDown(items[7], { key: "ArrowDown" });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(items[0], { key: "ArrowUp" });
    expect(items[7]).toHaveFocus();
    fireEvent.keyDown(items[7], { key: "Home" });
    expect(items[0]).toHaveFocus();
    fireEvent.click(items[6]);
    expect(items[6]).toHaveAttribute("aria-current", "true");
    expect(items[0]).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("heading", { level: 2, name: /Social/ })).toHaveFocus();
  });

  it("busca filtra as opções, avisa quando nada bate e Esc limpa sem sair", async () => {
    const onBack = vi.fn();
    renderPage(onBack);
    const tray = await screen.findByRole("checkbox", { name: /bandeja/ });
    const lang = screen.getByRole("radio", { name: "English" });
    const search = screen.getByRole("searchbox", { name: "Buscar nas configurações" });

    fireEvent.change(search, { target: { value: "BANDEJA" } });
    expect(tray.closest(".set-opt")).not.toHaveAttribute("hidden");
    expect(lang.closest(".set-opt")).toHaveAttribute("hidden");
    expect(screen.queryByText(/Nada encontrado/)).toBeNull();

    // O título do grupo também vale: "idioma" acha a escolha de idioma.
    fireEvent.change(search, { target: { value: "idioma" } });
    expect(lang.closest(".set-opt")).not.toHaveAttribute("hidden");

    fireEvent.change(search, { target: { value: "xyzzy" } });
    expect(await screen.findByText("Nada encontrado para “xyzzy”.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar busca" }));
    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(lang.closest(".set-opt")).not.toHaveAttribute("hidden");

    fireEvent.change(search, { target: { value: "bandeja" } });
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).toHaveValue("");
    expect(onBack).not.toHaveBeenCalled();
  });

  it("Ctrl+F leva o foco à busca", async () => {
    renderPage();
    await screen.findByRole("radio", { name: "English" });
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    expect(screen.getByRole("searchbox", { name: "Buscar nas configurações" })).toHaveFocus();
  });
});

describe("Fontes de metadados e proxy do IGDB", () => {
  it("subir grava a ordem; nas pontas o botão fica aria-disabled e não grava", async () => {
    renderPage();
    const up = await screen.findByRole("button", { name: "Subir Steam" });
    fireEvent.click(up);
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("metadata.order.text", "steam,igdb,gog"));
    // o foco acompanha a linha: o botão agora é o da primeira posição
    expect(screen.getByRole("button", { name: "Subir Steam" })).toHaveAttribute("aria-disabled", "true");
    (api.setSetting as ReturnType<typeof vi.fn>).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Subir Steam" }));
    expect(api.setSetting).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Descer GOG" }));
    expect(api.setSetting).not.toHaveBeenCalled();
  });

  it("descer mantém o foco no botão da linha e anuncia a nova posição", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: "Texto" });
    const down = within(list).getByRole("button", { name: "Descer IGDB" });
    down.focus();
    fireEvent.click(down);
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("metadata.order.text", "steam,igdb,gog"));
    await waitFor(() => expect(within(list).getByRole("button", { name: "Descer IGDB" })).toHaveFocus());
    expect(screen.getByText("IGDB: posição 2 de 3")).toHaveAttribute("aria-live", "polite");
  });

  it("desligar grava com - e restaurar volta ao padrão (vazio)", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: "Arte" });
    fireEvent.click(within(list).getByRole("checkbox", { name: "SteamGridDB" }));
    await waitFor(() =>
      expect(api.setSetting).toHaveBeenCalledWith("metadata.order.art", "steam_local,-steamgriddb,igdb,xbox_local"),
    );
    const reset = screen.getAllByRole("button", { name: "Restaurar ordem padrão" })[1];
    await waitFor(() => expect(reset).not.toHaveAttribute("aria-disabled"));
    fireEvent.click(reset);
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("metadata.order.art", ""));
  });

  it("o proxy do IGDB só aceita https e vazio volta ao padrão", async () => {
    store.set("igdb.proxy_url", "https://velho.example");
    renderPage();
    const input = await screen.findByLabelText("Endereço do proxy");
    await waitFor(() => expect(input).toHaveValue("https://velho.example"));
    fireEvent.change(input, { target: { value: "http://x.example" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Use um endereço https.");
    expect(api.setSetting).not.toHaveBeenCalledWith("igdb.proxy_url", expect.anything());
    fireEvent.change(input, { target: { value: " https://novo.example " } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("igdb.proxy_url", "https://novo.example"));
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("igdb.proxy_url", ""));
  });
});
