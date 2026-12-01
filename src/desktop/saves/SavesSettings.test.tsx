import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ReactNode } from "react";
import type { GameSummary } from "../../data/types";

const library = [{ id: 1, name: "Elden Ring", source: "steam", platforms: [] }] as unknown as GameSummary[];
vi.mock("../../data/api", () => ({
  downloadPrisma: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  pcgwGet: vi.fn(async () => null),
}));
vi.mock("../LibraryContext", () => ({
  useLibrary: () => ({ games: library, isLoading: false }),
}));

import { setLang } from "../../data/i18n";
import { SaveError, setSavesProvider, type SavesProvider } from "../../data/saves";
import { sampleSaves } from "../../data/savesSample";
import { ToastProvider } from "../../ui/Toast";
import SavesSettings from "./SavesSettings";

function mount(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>{node}</ToastProvider>
    </QueryClientProvider>,
  );
}

let p: SavesProvider;
const use = (o: Parameters<typeof sampleSaves>[0] = {}) => {
  p = sampleSaves({ delay: 0, ...o });
  setSavesProvider(p);
};

beforeEach(() => {
  cleanup();
  setLang("pt-BR");
  vi.clearAllMocks();
});

describe("SavesSettings", () => {
  test("nome do PC envia ao sair do campo e volta ao valor anterior quando o Prisma recusa", async () => {
    use();
    const set = vi.spyOn(p, "setConfig");
    mount(<SavesSettings onEmulators={() => {}} />);
    const input = (await screen.findByLabelText("Nome deste PC")) as HTMLInputElement;
    expect(input.value).toBe("PC-SALA");

    // Válido: grava `Sala`.
    fireEvent.change(input, { target: { value: "  Sala  " } });
    fireEvent.blur(input);
    await waitFor(() => expect(set).toHaveBeenCalledWith({ pc: "Sala" }));
    await waitFor(() => expect((screen.getByLabelText("Nome deste PC") as HTMLInputElement).value).toBe("Sala"));

    // Recusado (`invalid`): mostra toast e volta para `Sala` no input.
    set.mockRejectedValueOnce(new SaveError("invalid"));
    const cur = screen.getByLabelText("Nome deste PC") as HTMLInputElement;
    fireEvent.change(cur, { target: { value: "PC:1" } });
    fireEvent.blur(cur);
    await waitFor(() => expect(cur.value).toBe("Sala"));
    expect(await screen.findByText("O Prisma recusou o pedido.")).toBeInTheDocument();
  });

  test("Backup desligado no Prisma: oferece abrir o Prisma e tentar de novo", async () => {
    use({ bridge: "disabled" });
    const open = vi.spyOn(p, "openPrisma");
    const overview = vi.spyOn(p, "overview");
    mount(<SavesSettings onEmulators={() => {}} />);
    expect(await screen.findByText("O Backup está desligado no Prisma")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir o Prisma" }));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    const calls = overview.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(overview.mock.calls.length).toBeGreaterThan(calls));
  });
});
