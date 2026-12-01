import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ReactNode } from "react";
import type { GameSummary } from "../../data/types";

const library = [
  { id: 9, name: "Hades", source: "steam", platforms: [] },
  { id: 1, name: "Elden Ring", source: "steam", platforms: [] },
] as unknown as GameSummary[];
vi.mock("../../data/api", () => ({
  downloadPrisma: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  pcgwGet: vi.fn(async () => null),
  pickFolder: vi.fn(async () => null),
}));
vi.mock("../../data/queries", async (orig) => ({
  ...(await orig<typeof import("../../data/queries")>()),
  usePcgw: () => ({ data: { data: { saves: [{ system: "Windows", path: "%APPDATA%\\Hades" }] } } }),
}));
vi.mock("../../desktop/LibraryContext", () => ({
  useLibrary: () => ({ games: library, isLoading: false }),
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { setRunning } from "../../data/running";
import { setSavesProvider, type SavesProvider } from "../../data/saves";
import { sampleSaves } from "../../test/savesSample";
import { ToastProvider } from "../../ui/Toast";
import { FocusProvider, useFocus, type FocusApi } from "../focus/Focus";
import { EmuSavesOverlay, Saves, SavesTab, SavesTile, slotStepOptions } from "./Saves";

let focus: FocusApi;
function Grab() {
  focus = useFocus();
  return null;
}
function mount(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <FocusProvider>
          <Grab />
          {node}
        </FocusProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const press = (a: Parameters<FocusApi["act"]>[0]) => act(() => void focus.act(a));
const down = () => act(() => void focus.move("down"));
let p: SavesProvider;
const use = (o: Parameters<typeof sampleSaves>[0] = {}) => {
  p = sampleSaves({ delay: 0, ...o });
  setSavesProvider(p);
};
const elden = { id: 1, name: "Elden Ring" };

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
  // Caixas falsas: cada focável numa linha, na ordem do documento (o jsdom não tem layout).
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const all = [...document.querySelectorAll("[data-f]")];
    const i = all.indexOf(this);
    const top = i < 0 ? 0 : i * 100;
    const h = i < 0 ? 100_000 : 80;
    return { left: 0, top, right: 400, bottom: top + h, width: 400, height: h, x: 0, y: top, toJSON() {} } as DOMRect;
  });
});

describe("Saves na TV", () => {
  test("o direcional passa por todos os slots, e A abre a gaveta com o foco em Cancelar", async () => {
    use();
    const restore = vi.spyOn(p, "restore");
    mount(<Saves game={elden} onBack={() => {}} />);
    await waitFor(() => expect(focus.focused?.classList.contains("tv-svslot")).toBe(true));
    const slots = [...document.querySelectorAll<HTMLElement>(".tv-svslot")];
    // Fixos no topo e o igual a este PC ficam de fora: o foco começa no mais novo que dá para restaurar.
    const first = slots.findIndex((x) => !("cur" in x.dataset) && !("pin" in x.dataset));
    expect(focus.focused).toBe(slots[first]);
    const seen = new Set([focus.focused]);
    for (let i = 0; i < slots.length; i++) {
      down();
      seen.add(focus.focused);
    }
    slots.slice(0, first).forEach((x) => {
      act(() => focus.setFocus(x));
      seen.add(focus.focused);
    });
    expect(slots.every((s) => seen.has(s))).toBe(true);

    // O slot igual a este PC não restaura.
    act(() => focus.setFocus(document.querySelector<HTMLElement>(".tv-svslot[data-cur]")));
    press("confirm");
    expect(screen.queryByTestId("tv-restore")).toBeNull();

    act(() => focus.setFocus(slots[first]));
    press("confirm");
    const drawer = await screen.findByTestId("tv-restore");
    expect(focus.focused?.textContent).toBe("Cancelar");
    expect(drawer.contains(focus.focused)).toBe(true);
    press("confirm");
    await waitFor(() => expect(screen.queryByTestId("tv-restore")).toBeNull());
    expect(restore).not.toHaveBeenCalled();

    act(() => focus.setFocus(slots[first]));
    press("confirm");
    await screen.findByTestId("tv-restore");
    down();
    expect(focus.focused?.textContent).toMatch(/^Restaurar este save/);
    press("confirm");
    await waitFor(() => expect(restore).toHaveBeenCalledWith("Elden Ring", slots[first].dataset.slot));
  });

  test("a nuvem da Steam traria arquivos de volta: a gaveta oferece Só o Launcher", async () => {
    use();
    const setGame = vi.spyOn(p, "setGame");
    mount(<Saves game={elden} onBack={() => {}} />);
    await waitFor(() => expect(focus.focused?.classList.contains("tv-svslot")).toBe(true));
    press("confirm");
    await screen.findByTestId("tv-restore");
    down();
    press("confirm");
    const drawer = await screen.findByTestId("tv-steamback");
    expect(drawer.textContent).toMatch(/save_r0\.sav/);
    expect(focus.focused?.textContent).toBe("Manter junto com a Steam");
    down();
    press("confirm");
    await waitFor(() => expect(setGame).toHaveBeenCalledWith("Elden Ring", { steamMode: "launcherOnly" }));
    await waitFor(() => expect(screen.queryByTestId("tv-steamback")).toBeNull());
  });

  test("B na gaveta fecha só a gaveta; B na tela volta", async () => {
    use();
    const back = vi.fn();
    mount(<Saves game={elden} onBack={back} />);
    await waitFor(() => expect(focus.focused?.classList.contains("tv-svslot")).toBe(true));
    press("confirm");
    await screen.findByTestId("tv-restore");
    press("back");
    await waitFor(() => expect(screen.queryByTestId("tv-restore")).toBeNull());
    expect(back).not.toHaveBeenCalled();
    expect(focus.focused?.classList.contains("tv-svslot")).toBe(true);
    press("back");
    expect(back).toHaveBeenCalled();
  });

  test("Y fixa e solta o slot em foco", async () => {
    use();
    const setSlot = vi.spyOn(p, "setSlot");
    mount(<Saves game={elden} onBack={() => {}} />);
    await waitFor(() => expect(focus.focused?.classList.contains("tv-svslot")).toBe(true));
    const name = focus.focused!.dataset.slot;
    press("filters");
    await waitFor(() => expect(setSlot).toHaveBeenCalledWith("Elden Ring", name, { pinned: true }));
    await waitFor(() => expect(focus.focused?.textContent).toMatch(/Fixo/));
  });

  test("X faz o backup agora", async () => {
    use();
    const backup = vi.spyOn(p, "backup");
    mount(<Saves game={elden} onBack={() => {}} />);
    await waitFor(() => expect(focus.focused?.classList.contains("tv-svslot")).toBe(true));
    press("details");
    await waitFor(() => expect(backup).toHaveBeenCalledWith("Elden Ring"));
  });

  test("jogo sem backup: o foco chega em Ligar e a gaveta liga", async () => {
    use();
    const enable = vi.spyOn(p, "enable");
    mount(<Saves game={{ id: 9, name: "Hades" }} onBack={() => {}} />);
    await waitFor(() => expect(focus.focused?.textContent).toBe("Ligar o backup"));
    press("confirm");
    await screen.findByTestId("tv-enable");
    expect(focus.focused?.textContent).toBe("Cancelar");
    down();
    press("confirm");
    await waitFor(() => expect(enable).toHaveBeenCalledWith(expect.objectContaining({ name: "Hades", savePath: "%APPDATA%\\Hades" })));
  });

  test("sem Prisma: explica e o foco chega no botão", async () => {
    use({ bridge: "noPrisma" });
    mount(<Saves game={elden} onBack={() => {}} />);
    expect(await screen.findByText("O backup de saves é feito pelo Prisma")).toBeInTheDocument();
    await waitFor(() => expect(focus.focused?.textContent).toBe("Baixar o Prisma"));
  });

  test("o nome do slot vem do teclado na tela: OK grava, B desiste", async () => {
    use();
    const setSlot = vi.spyOn(p, "setSlot");
    mount(<Saves game={elden} onBack={() => {}} />);
    await waitFor(() => expect(focus.focused?.classList.contains("tv-svslot")).toBe(true));
    const name = focus.focused!.dataset.slot;
    press("view");
    await waitFor(() => expect(document.querySelector(".tv-kb")).not.toBeNull());
    const key = (l: string) => screen.getByText(l, { selector: ".tv-kb button" });
    act(() => focus.setFocus(key("A")));
    press("confirm");
    act(() => focus.setFocus(key("OK")));
    press("confirm");
    await waitFor(() => expect(setSlot).toHaveBeenCalledWith("Elden Ring", name, { label: "a" }));

    press("view");
    await waitFor(() => expect(document.querySelector(".tv-kb")).not.toBeNull());
    press("back");
    await waitFor(() => expect(document.querySelector(".tv-kb")).toBeNull());
    expect(setSlot).toHaveBeenCalledTimes(1);
  });

  test("sem pasta: o botão abre o seletor de pasta", async () => {
    use();
    mount(<Saves game={{ id: 3, name: "The Witcher 3" }} onBack={() => {}} />);
    await waitFor(() => expect(focus.focused?.textContent).toBe("Escolher a pasta…"));
    press("confirm");
    await waitFor(() => expect(api.pickFolder).toHaveBeenCalled());
  });

  test("com o jogo aberto, A não abre a gaveta e o detalhe pede para fechar", async () => {
    use();
    mount(<Saves game={elden} onBack={() => {}} />);
    await waitFor(() => expect(focus.focused?.classList.contains("tv-svslot")).toBe(true));
    act(() => setRunning(1, true));
    try {
      expect(await screen.findByText("Feche o jogo antes de restaurar.")).toBeInTheDocument();
      press("confirm");
      expect(screen.queryByTestId("tv-restore")).toBeNull();
    } finally {
      act(() => setRunning(1, false));
    }
  });

  test("sem pasta: B ainda tem de onde partir", async () => {
    use();
    const back = vi.fn();
    mount(<Saves game={{ id: 3, name: "The Witcher 3" }} onBack={back} />);
    await screen.findByText("Falta a pasta do save");
    await waitFor(() => expect(focus.focused).not.toBeNull());
    press("back");
    expect(back).toHaveBeenCalled();
  });

  test("o bloco da página do jogo mostra o estado e os slots", async () => {
    use();
    mount(<SavesTile game={elden} onPress={() => {}} />);
    expect(await screen.findByText("Sincronizado")).toBeInTheDocument();
    expect(screen.getByTestId("tv-saves-tile").textContent).toMatch(/de 10 slots/);
  });

  test("configuração por jogo: slots até 1000, pasta customizada, modo Steam e desligar backup", async () => {
    use();
    const setGame = vi.spyOn(p, "setGame");
    vi.mocked(api.pickFolder).mockResolvedValueOnce("D:\\CustomSaves\\Elden");
    mount(<Saves game={elden} onBack={() => {}} />);
    await waitFor(() => expect(focus.focused?.classList.contains("tv-svslot")).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "Configurar" }));
    const cfg = await screen.findByTestId("tv-save-config");

    // Passa limite para próprio e volta 1 passo a partir de 10 passando para 1000.
    const row = (label: string) => screen.getByText(label, { selector: ".tv-opt div" }).closest<HTMLElement>("[data-f]")!;
    act(() => focus.setFocus(row("Slots")));
    press("right");
    await waitFor(() => expect(setGame).toHaveBeenCalledWith("Elden Ring", { keep: 10 }));

    act(() => focus.setFocus(row("Próprio")));
    for (const next of [5, 3, 2, 1, 1000]) {
      press("left");
      await waitFor(() => expect(setGame).toHaveBeenCalledWith("Elden Ring", { keep: next }));
      await waitFor(() => expect(row("Próprio")).toHaveTextContent(String(next)));
    }

    fireEvent.click(row("Pasta do save"));
    await waitFor(() => expect(setGame).toHaveBeenCalledWith("Elden Ring", { savePath: "D:\\CustomSaves\\Elden" }));

    act(() => focus.setFocus(row("Steam Cloud")));
    press("left");
    await waitFor(() => expect(setGame).toHaveBeenCalledWith("Elden Ring", { steamMode: "launcherOnly" }));

    fireEvent.click(row("Backup deste jogo"));
    await waitFor(() => expect(setGame).toHaveBeenCalledWith("Elden Ring", { on: false }));
    await waitFor(() => expect(cfg.isConnected).toBe(false));
  });
});

describe("Aba Saves do Início", () => {
  test("lista jogos e emuladores com backup; A abre os slots e X faz o backup do jogo em foco", async () => {
    use();
    const backup = vi.spyOn(p, "backup");
    const onOpen = vi.fn();
    mount(<SavesTab onOpen={onOpen} onLibrary={() => {}} />);
    await waitFor(() => expect(focus.focused?.dataset.svg).toBe("Elden Ring"));
    expect(screen.getByText("Jogos de PC")).toBeInTheDocument();
    expect(screen.getByText("DuckStation")).toBeInTheDocument();
    // Dolphin não tem saves no backup.
    expect(screen.queryByText("Dolphin")).toBeNull();
    // O jogo casa com a biblioteca pelo nome: o Select abre o menu dele.
    expect(focus.focused?.dataset.g).toBe("1");
    press("details");
    await waitFor(() => expect(backup).toHaveBeenCalledWith("Elden Ring"));
    press("confirm");
    expect(onOpen).toHaveBeenCalledWith({ id: 1, name: "Elden Ring" });
  });

  test("A num emulador envia os arquivos dele, e Y não abre os filtros", async () => {
    use();
    const send = vi.spyOn(p, "backupEmulator");
    mount(<SavesTab onOpen={() => {}} onLibrary={() => {}} />);
    await waitFor(() => expect(focus.focused?.dataset.svg).toBe("Elden Ring"));
    // O save state mais novo do DuckStation veio de outra versão: o aviso fica embaixo da linha.
    expect(screen.getByRole("note")).toHaveTextContent(/NOTEBOOK.*0\.1-7390/);
    act(() => focus.setFocus(document.querySelector<HTMLElement>('[data-sve="duckstation"]')));
    press("confirm");
    await waitFor(() => expect(send).toHaveBeenCalledWith("duckstation"));
    let used = false;
    act(() => void (used = focus.act("filters")));
    expect(used).toBe(true);
  });

  test("sem nada com backup: o aviso leva à Biblioteca", async () => {
    use({ empty: true });
    const real = p.overview.bind(p);
    p.overview = async () => ({ ...(await real()), emulators: [] });
    const onLibrary = vi.fn();
    mount(<SavesTab onOpen={() => {}} onLibrary={onLibrary} />);
    expect(await screen.findByText("Nenhum jogo com backup")).toBeInTheDocument();
    await waitFor(() => expect(focus.focused?.textContent).toBe("Ver a biblioteca"));
    press("confirm");
    expect(onLibrary).toHaveBeenCalled();
  });

  test("sem o Prisma: o botão baixa o Prisma", async () => {
    use({ bridge: "noPrisma" });
    mount(<SavesTab onOpen={() => {}} onLibrary={() => {}} />);
    await waitFor(() => expect(focus.focused?.tagName).toBe("BUTTON"));
    press("confirm");
    await waitFor(() => expect(api.downloadPrisma).toHaveBeenCalled());
  });

  test("Backup desligado no Prisma: explica, abre o Prisma e permite tentar de novo", async () => {
    use({ bridge: "disabled" });
    const open = vi.spyOn(p, "openPrisma");
    const overview = vi.spyOn(p, "overview");
    mount(<SavesTab onOpen={() => {}} onLibrary={() => {}} />);
    expect(await screen.findByText("O Backup está desligado no Prisma")).toBeInTheDocument();
    await waitFor(() => expect(focus.focused?.textContent).toBe("Abrir o Prisma"));
    press("confirm");
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    const before = overview.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(overview.mock.calls.length).toBeGreaterThan(before));
  });

  test("jogos do Drive (outro PC) aparecem na aba e permitem escolher a pasta", async () => {
    use({ empty: true, driveGames: ["Silent Hill 2"] });
    const real = p.overview.bind(p);
    p.overview = async () => ({ ...(await real()), emulators: [] });
    const onOpen = vi.fn();
    mount(<SavesTab onOpen={onOpen} onLibrary={() => {}} />);
    expect(await screen.findByText("No Google Drive")).toBeInTheDocument();
    await waitFor(() => expect(focus.focused?.dataset.svd).toBe("Silent Hill 2"));
    press("confirm");
    expect(onOpen).toHaveBeenCalledWith({ id: -1, name: "Silent Hill 2" });
  });

  test("Select num emulador chama onOpenEmu; EmuSavesOverlay sem pasta pede pasta; slotStepOptions preserva > 1000", async () => {
    expect(slotStepOptions(1500).map((o) => o.value)).toContain("1500");

    use();
    const onOpenEmu = vi.fn();
    mount(<SavesTab onOpen={() => {}} onOpenEmu={onOpenEmu} onLibrary={() => {}} />);
    await waitFor(() => expect(document.querySelector('[data-sve="duckstation"]')).not.toBeNull());
    act(() => focus.setFocus(document.querySelector<HTMLElement>('[data-sve="duckstation"]')));
    press("view");
    expect(onOpenEmu).toHaveBeenCalledWith(expect.objectContaining({ id: "duckstation", name: "DuckStation" }));

    vi.mocked(api.pickFolder).mockResolvedValueOnce("D:\\Emus\\Cemu\\saves");
    const setEmu = vi.spyOn(p, "setEmulator");
    cleanup();
    mount(
      <EmuSavesOverlay
        emu={{
          id: "cemu",
          name: "Cemu",
          version: "2.0",
          saves: false,
          states: false,
          hasStates: false,
          dir: "",
          last: null,
          stateFrom: null,
          files: [],
        }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText(/O Launcher não achou uma pasta de saves do Cemu/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Escolher a pasta…").closest("[data-f]")!);
    await waitFor(() => expect(api.pickFolder).toHaveBeenCalled());
    await waitFor(() => expect(setEmu).toHaveBeenCalledWith("cemu", { dir: "D:\\Emus\\Cemu\\saves" }));
  });
});
