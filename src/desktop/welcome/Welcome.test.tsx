import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../data/i18n";

// A tela inteira roda de verdade; só o invoke do Tauri é falso: grava as configurações num mapa e
// responde vazio ao resto. Assim o teste vê exatamente quais comandos cada passo chama.
const store = new Map<string, string>();
const calls: [string, unknown][] = [];
const replies: Record<string, (args: Record<string, unknown>) => unknown> = {
  get_setting: (a) => store.get(a.key as string) ?? null,
  set_setting: (a) => void store.set(a.key as string, a.value as string),
  list_games: () => [],
  list_emulators: () => [],
  find_emulators: () => [],
  list_rom_folders: () => [],
  emulator_platforms: () => [],
  emulator_defaults: () => ({}),
  store_status: () => [],
  detect_stores: () => ({ steam: null, epic: false, gog: false, xbox: false }),
  prisma_status: () => ({ installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false }),
  install_mode: () => ({
    mode: "install",
    installed: true,
    mediaDir: "C:\\AppData\\Prisma\\media",
    mediaAppdata: "C:\\AppData\\Prisma\\media",
    mediaLauncher: null,
    dataDir: "C:\\AppData\\Prisma",
    errors: [],
  }),
  metadata_scope_counts: () => ({ all: 3, installed: 1 }),
  has_credential: () => false,
  overlay_everywhere: () => false,
  overlay_shortcut: () => "shift+Tab",
  get_autostart: () => ({ enabled: false, minimized: false }),
  social_status: () => ({ enabled: false }),
};

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    calls.push([cmd, args]);
    return replies[cmd]?.(args) ?? null;
  }),
  convertFileSrc: (p: string) => p,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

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

const rail = () => within(screen.getByRole("navigation", { name: /passos/i }));
const railStep = (name: string) => rail().getByRole("button", { name: new RegExp(`^\\d\\d${name}`) });
const title = () => screen.getByRole("heading", { level: 2 });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const HEAVY = ["refresh_library", "scan_roms", "refresh_stores", "refresh_achievements"];
const heavy = () => calls.filter(([c]) => HEAVY.includes(c)).map(([c]) => c);

beforeEach(() => {
  store.clear();
  calls.length = 0;
  setLang("pt-BR");
});

describe("Boas-vindas", () => {
  it("mostra os 14 passos em quatro grupos e abre no primeiro", async () => {
    renderWelcome();
    await screen.findByText("Passo 1 de 14");
    expect(rail().getAllByRole("button")).toHaveLength(14);
    expect(railStep("Idioma")).toHaveAttribute("aria-current", "step");
    expect(title()).toHaveTextContent("Idioma");
  });

  it("Continuar e Voltar andam, gravam o passo e marcam o feito no trilho", async () => {
    renderWelcome();
    await screen.findByText("Passo 1 de 14");
    click("Continuar");
    await waitFor(() => expect(title()).toHaveTextContent("Instalação"));
    expect(store.get("welcome.step")).toBe("1");
    expect(railStep("Idioma")).toHaveAccessibleName(/visto/);
    click("Voltar");
    await waitFor(() => expect(title()).toHaveTextContent("Idioma"));
    expect(store.get("welcome.step")).toBe("0");
  });

  it("volta ao passo gravado (a troca de modo reabre o launcher)", async () => {
    store.set("welcome.step", "8");
    renderWelcome();
    await waitFor(() => expect(title()).toHaveTextContent("Overlay"));
    expect(railStep("Overlay")).toHaveAttribute("aria-current", "step");
  });

  it("o trilho leva direto a qualquer passo", async () => {
    renderWelcome();
    await screen.findByText("Passo 1 de 14");
    fireEvent.click(railStep("Social"));
    await waitFor(() => expect(title()).toHaveTextContent("Social"));
    expect(screen.getByText("Passo 10 de 14")).toBeInTheDocument();
  });

  it("Pular tudo vai ao resumo sem terminar nem procurar nada", async () => {
    renderWelcome();
    await screen.findByText("Passo 1 de 14");
    click("Pular tudo");
    await waitFor(() => expect(title()).toHaveTextContent("Tudo pronto"));
    expect(screen.queryByRole("button", { name: "Pular tudo" })).toBeNull();
    expect(store.has("welcome.done")).toBe(false);
    expect(heavy()).toEqual([]);
  });

  it("Mudar no resumo volta ao passo daquela escolha", async () => {
    store.set("welcome.step", "13");
    renderWelcome();
    const summary = await screen.findByTestId("summary");
    expect(summary).toHaveTextContent("Procurados ao sair daqui");
    fireEvent.click(within(summary).getByRole("button", { name: "Mudar: Emuladores" }));
    await waitFor(() => expect(title()).toHaveTextContent("Emuladores"));
    expect(store.get("welcome.step")).toBe("5");
  });

  it("passa pelos 14 passos sem nada pesado; só o fim grava e começa a procura", async () => {
    renderWelcome();
    await screen.findByText("Passo 1 de 14");
    for (let n = 2; n <= 14; n++) {
      click("Continuar");
      await screen.findByText(`Passo ${n} de 14`);
    }
    expect(heavy()).toEqual([]);
    click("Ir para a biblioteca");
    await waitFor(() => expect(heavy()).toEqual(["refresh_library"]));
    const done = calls.findIndex(([c, a]) => c === "set_setting" && (a as { key: string }).key === "welcome.done");
    const scan = calls.findIndex(([c]) => c === "refresh_library");
    expect(done).toBeGreaterThanOrEqual(0);
    expect(done).toBeLessThan(scan);
    expect(store.get("welcome.done")).toBe("true");
  });

  it("idioma troca a tela na hora e grava", async () => {
    renderWelcome();
    fireEvent.click(await screen.findByRole("radio", { name: /English/ }));
    await waitFor(() => expect(store.get("lang")).toBe("en"));
    expect(await screen.findByRole("button", { name: "Continue" })).toBeInTheDocument();
  });

  it("overlay: escolher o do launcher usa o mesmo comando das Configurações", async () => {
    store.set("welcome.step", "8");
    renderWelcome();
    fireEvent.click(await screen.findByRole("radio", { name: /Sim, usar o do launcher/ }));
    await waitFor(() => expect(calls).toContainEqual(["set_overlay_everywhere", { on: true }]));
    expect(screen.getByTestId("overlay-shortcut")).toHaveTextContent("Shift");
  });

  it("metadados: a escolha grava a mesma chave das Configurações", async () => {
    store.set("welcome.step", "6");
    renderWelcome();
    fireEvent.click(await screen.findByRole("radio", { name: "Só dos instalados" }));
    await waitFor(() => expect(store.get("metadata.scope")).toBe("installed"));
  });
});
