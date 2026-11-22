import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Candidate, GameSummary } from "../data/types";
import { setLang } from "../data/i18n";

vi.mock("../data/api", () => ({
  metadataCandidates: vi.fn(async (id: number, query: string | null = null): Promise<Candidate[]> =>
    query
      ? [{ provider: "igdb", providerId: "9", name: query, year: 2008, coverUrl: null, confidence: 0.7 }]
      : id === 1
        ? [
            { provider: "steamgriddb", providerId: "5", name: "Tales of the Abyss", year: null, coverUrl: null, confidence: 1 },
            { provider: "igdb", providerId: "ps2", name: "Tales of the Abyss", year: 2005, coverUrl: null, confidence: 1 },
          ]
        : [],
  ),
  metadataConfirm: vi.fn(async () => {}),
  ignoreGame: vi.fn(async () => {}),
  unignoreGame: vi.fn(async () => {}),
  refreshLibrary: vi.fn(async () => {}),
  addManualGame: vi.fn(async () => 1),
}));

vi.mock("../data/assets", () => ({ assetUrl: () => undefined }));

import * as api from "../data/api";
import { ToastProvider } from "../ui/Toast";
import ReviewDialog from "./ReviewDialog";

function game(id: number, name: string, p: Partial<GameSummary> = {}): GameSummary {
  return {
    id,
    source: "emulator",
    sourceId: `rom${id}`,
    name,
    installDir: "",
    launch: { kind: "uri", uri: "x://" },
    installed: true,
    hidden: false,
    favorite: false,
    addedAt: 0,
    lastPlayed: null,
    metadataState: "needs_confirm",
    playtimeSecs: 0,
    tags: [],
    collections: [],
    coverThumb: null,
    iconThumb: null,
    bannerThumb: null,
    genres: [],
    platforms: ["PS2"],
    year: null,
    developer: null,
    ...p,
  } as GameSummary;
}

function open(games: GameSummary[], onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ReviewDialog games={games} onClose={onClose} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return onClose;
}

beforeEach(() => {
  setLang("pt-BR");
  for (const f of Object.values(api)) if (vi.isMockFunction(f)) f.mockClear();
});

describe("Análise manual", () => {
  it("pergunta pelo palpite do IGDB, Enter confirma, Pular segue e o fim resume", async () => {
    open([game(1, "tales_abyss_disc1"), game(2, "setup")]);
    expect(screen.getByText("1 de 2")).toBeInTheDocument();
    expect(await screen.findByText("Este jogo é Tales of the Abyss (2005 · PS2 · IGDB)?")).toBeInTheDocument();
    const yes = screen.getByTestId("review-yes");
    await waitFor(() => expect(yes).toHaveFocus());
    fireEvent.click(yes);
    await waitFor(() =>
      expect(api.metadataConfirm).toHaveBeenCalledWith(1, expect.objectContaining({ provider: "igdb", providerId: "ps2" })),
    );

    expect(await screen.findByText("2 de 2")).toBeInTheDocument();
    expect(await screen.findByText(/Nenhum provedor achou este jogo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pular" }));
    expect(await screen.findByText("1 confirmado, 1 pulado")).toBeInTheDocument();
  });

  it("N abre a escolha, a busca por outro nome lista e clicar confirma esse", async () => {
    open([game(1, "tales_abyss_disc1")]);
    fireEvent.keyDown(await screen.findByTestId("review-yes"), { key: "n" });
    const box = screen.getByRole("textbox", { name: "Buscar por outro nome" });
    fireEvent.change(box, { target: { value: "Tales of Vesperia" } });
    fireEvent.submit(box.closest("form")!);
    await waitFor(() => expect(api.metadataCandidates).toHaveBeenCalledWith(1, "Tales of Vesperia"));
    fireEvent.click(await screen.findByRole("button", { name: /Tales of Vesperia/ }));
    await waitFor(() =>
      expect(api.metadataConfirm).toHaveBeenCalledWith(1, expect.objectContaining({ providerId: "9" })),
    );
    expect(await screen.findByText("1 confirmado")).toBeInTheDocument();
  });

  it("Não é jogo ignora e conta no resumo", async () => {
    open([game(1, "tales_abyss_disc1")]);
    fireEvent.click(await screen.findByRole("button", { name: "Não é jogo · Ignorar" }));
    await waitFor(() => expect(api.ignoreGame).toHaveBeenCalledWith(1));
    expect(await screen.findByText("0 confirmados, 1 ignorado")).toBeInTheDocument();
  });
});
