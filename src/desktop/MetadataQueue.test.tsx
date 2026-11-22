import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../data/i18n";
import type { QueueSnapshot } from "../data/types";

let snapshot: QueueSnapshot | Error;

vi.mock("../data/api", () => ({
  metadataQueue: vi.fn(async () => {
    if (snapshot instanceof Error) throw snapshot;
    return snapshot;
  }),
}));
vi.mock("../data/assets", () => ({ assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined) }));
const reviewMetadata = vi.hoisted(() => vi.fn());
vi.mock("./LibraryContext", () => ({
  useLibrary: () => ({
    games: [
      { id: 2, name: "Halo", coverThumb: "C:/capas/2.jpg", metadataState: "done", hidden: false },
      { id: 7, name: "setup", coverThumb: null, metadataState: "needs_confirm", hidden: false },
      { id: 8, name: "rom", coverThumb: null, metadataState: "none", hidden: false },
      { id: 9, name: "oculto", coverThumb: null, metadataState: "none", hidden: true },
    ],
    reviewMetadata,
  }),
}));

import * as api from "../data/api";
import MetadataCounter from "./MetadataQueue";

function renderCounter() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MetadataCounter ready={312} total={2299} />
    </QueryClientProvider>,
  );
}

const open = () => fireEvent.click(screen.getByRole("button", { name: /Metadados/ }));

beforeEach(() => {
  setLang("pt-BR");
  vi.mocked(api.metadataQueue).mockClear();
});

describe("contador de metadados", () => {
  it("só consulta a fila quando o popover abre", async () => {
    snapshot = { recent: [], current: null, upcoming: [], pending: 0 };
    renderCounter();
    expect(screen.getByRole("button", { name: /Metadados/ })).toHaveTextContent(/312\/2\D299/);
    expect(api.metadataQueue).not.toHaveBeenCalled();
    open();
    await waitFor(() => expect(api.metadataQueue).toHaveBeenCalledTimes(1));
  });

  it("mostra anteriores com o resultado, o atual e os próximos", async () => {
    snapshot = {
      recent: [
        { gameId: 1, name: "Tomba!", result: "done" },
        { gameId: 5, name: "Sem Fonte", result: "no_data" },
        { gameId: 6, name: "Caiu", result: "error" },
      ],
      current: { gameId: 2, name: "Halo", result: null },
      upcoming: [{ gameId: 3, name: "Portal", result: null }],
      pending: 4,
    };
    renderCounter();
    open();
    const panel = await screen.findByTestId("metadata-queue");
    expect(await within(panel).findByText("Tomba!")).toBeInTheDocument();
    expect(within(panel).getByText("Baixado")).toBeInTheDocument();
    expect(within(panel).getByText("Sem dados")).toBeInTheDocument();
    expect(within(panel).getByText("Erro")).toBeInTheDocument();
    const now = within(panel).getByText("Halo").closest("li") as HTMLElement;
    expect(now).toHaveAttribute("data-now");
    expect(now.querySelector("img")).toHaveAttribute("src", expect.stringContaining("2.jpg"));
    expect(within(panel).getByText("Portal")).toBeInTheDocument();
    expect(within(panel).getByText("e mais 3 esperando")).toBeInTheDocument();
  });

  it("Revisar N jogos fecha o painel e abre a Análise manual com os jogos à espera, sem os ocultos", async () => {
    snapshot = { recent: [], current: null, upcoming: [], pending: 0 };
    renderCounter();
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Revisar 2 jogos" }));
    expect(reviewMetadata).toHaveBeenCalledWith([expect.objectContaining({ id: 7 }), expect.objectContaining({ id: 8 })]);
    await waitFor(() => expect(screen.queryByTestId("metadata-queue")).toBeNull());
  });

  it("fila vazia diz que não há nada", async () => {
    snapshot = { recent: [], current: null, upcoming: [], pending: 0 };
    renderCounter();
    open();
    expect(await screen.findByText("Nada na fila.")).toBeInTheDocument();
  });

  it("falha ao carregar mostra o erro com Tentar de novo, não uma fila vazia", async () => {
    snapshot = new Error("boom");
    renderCounter();
    open();
    expect(await screen.findByTestId("load-error")).toBeInTheDocument();
    expect(screen.queryByText("Nada na fila.")).not.toBeInTheDocument();
    snapshot = { recent: [], current: null, upcoming: [], pending: 0 };
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Nada na fila.")).toBeInTheDocument();
  });

  it("Esc fecha o popover", async () => {
    snapshot = { recent: [], current: null, upcoming: [], pending: 0 };
    renderCounter();
    open();
    await screen.findByTestId("metadata-queue");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("metadata-queue")).not.toBeInTheDocument());
  });
});
