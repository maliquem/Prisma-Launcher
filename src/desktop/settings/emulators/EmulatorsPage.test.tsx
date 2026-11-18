import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, test, vi } from "vitest";
import type { Emulator } from "../../../data/types";

const emu = (id: number, name: string): Emulator => ({ id, name, preset: null, exe: `C:\\${name}.exe`, profiles: [] });

vi.mock("../../../data/api", () => ({
  listEmulators: vi.fn(async () => [emu(1, "Alfa"), emu(2, "Beta")]),
  saveEmulator: vi.fn(async () => 1),
  deleteEmulator: vi.fn(async () => {}),
}));
vi.mock("../../../data/assets", () => ({ assetUrl: () => undefined }));

import { setLang } from "../../../data/i18n";
import EmulatorsPage from "./EmulatorsPage";

beforeEach(() => setLang("pt-BR"));

test("trocar de emulador com rascunho pergunta; Cancelar mantém o texto", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <EmulatorsPage />
    </QueryClientProvider>,
  );
  const name = await screen.findByDisplayValue("Alfa");
  fireEvent.change(name, { target: { value: "Alfa editado" } });
  fireEvent.click(screen.getByRole("button", { name: /Beta/ }));
  const dialog = await screen.findByTestId("confirm-dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());
  expect(screen.getByDisplayValue("Alfa editado")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /Beta/ }));
  fireEvent.click(within(await screen.findByTestId("confirm-dialog")).getByRole("button", { name: "Descartar" }));
  expect(await screen.findByDisplayValue("Beta")).toBeInTheDocument();
});
