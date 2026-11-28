import { render, screen, waitFor } from "@testing-library/react";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { describe, expect, test, vi } from "vitest";
import { OPEN_MS } from "./ui/LogoMotion";

vi.mock("./desktop/Shell", () => ({ default: () => <p>biblioteca</p> }));
vi.mock("./desktop/welcome/Welcome", () => ({ default: () => <p>boas-vindas</p> }));
vi.mock("./tv/TvApp", () => ({ default: () => <p>tela cheia</p> }));
vi.mock("./social/notify/NotificationCenter", () => ({ NotificationCenter: () => null }));

const calls: string[] = [];
// O IPC falso fica até o fim do arquivo: os listeners se desfazem depois do teste e ainda o chamam.
function backend(settings: Record<string, string>) {
  calls.length = 0;
  mockWindows("main");
  mockIPC(
    (cmd, args) => {
      calls.push(cmd);
      if (cmd === "get_setting") return settings[(args as { key: string }).key] ?? null;
      return cmd.startsWith("list_") ? [] : null;
    },
    { shouldMockEvents: true },
  );
}

// O App guarda as consultas num cliente do módulo: cada teste carrega um novo (a 1ª carga, aqui, é a lenta).
await import("./App");
async function app() {
  vi.resetModules();
  const { default: App } = await import("./App");
  return <App />;
}

// Cada teste espera a abertura inteira de verdade (~2,8 s); com a suíte toda rodando, carregar o App pesa mais.
describe("abertura: o app monta por baixo dela", { timeout: 20_000 }, () => {
  test("com a abertura ligada, o app monta na troca e a varredura é pedida no fim", async () => {
    backend({ "welcome.done": "true" });
    render(await app());
    expect(await screen.findByText("biblioteca")).toBeInTheDocument();
    expect(calls).not.toContain("refresh_library");
    await waitFor(() => expect(calls).toContain("refresh_library"), { timeout: OPEN_MS + 1000 });
  });

  test("com a abertura desligada o app monta mesmo assim; sem a boas-vindas feita não varre", async () => {
    backend({ "ui.anim_open": "false" });
    render(await app());
    expect(await screen.findByText("boas-vindas")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, OPEN_MS + 200));
    expect(calls).not.toContain("refresh_library");
  });
});
