import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameDetail } from "../../data/types";

let detail: GameDetail;
vi.mock("../../data/api", () => ({
  getGame: vi.fn(async () => detail),
  listGames: vi.fn(async () => []),
  listTags: vi.fn(async () => ["rpg", "coop"]),
  listCollections: vi.fn(async () => [{ id: 3, name: "Clássicos", gameCount: 0 }]),
  setOverride: vi.fn(async () => {}),
  getGameEdit: vi.fn(async () => ({
    general: {
      name: { source: "Breath of Fire IV", edited: null },
      sortName: { source: null, edited: null },
      releaseDate: { source: "2000-04-27", edited: null },
      description: { source: "Um RPG.", edited: null },
      terms: { developers: { source: ["Capcom"], edited: null } },
      userScore: { source: null, edited: null },
      criticScore: { source: null, edited: null },
      criticSource: null,
      communityScore: { source: null, edited: null },
      tags: [],
      collections: [],
    },
    advanced: { version: { source: null, edited: null }, notes: { source: null, edited: null } },
  })),
  saveGameEdit: vi.fn(async () => {}),
  setHidden: vi.fn(async () => {}),
  setFavorite: vi.fn(async () => {}),
  tagGame: vi.fn(async () => {}),
  untagGame: vi.fn(async () => {}),
  addToCollection: vi.fn(async () => {}),
  removeFromCollection: vi.fn(async () => {}),
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { ToastProvider } from "../../ui/Toast";
import { FocusProvider } from "../focus/Focus";
import { Edit } from "./Edit";

const row = async (label: string) => (await screen.findByText(label)).closest<HTMLElement>("[data-f]")!;

function mount(onBack = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <FocusProvider>
          <Edit id={7} onBack={onBack} />
        </FocusProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { onBack };
}

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
  detail = {
    id: 7,
    name: "Breath of Fire IV",
    source: "steam",
    sourceId: "7",
    installDir: "",
    launch: { kind: "uri", uri: "steam://run/7" },
    installed: true,
    hidden: false,
    favorite: false,
    addedAt: 0,
    lastPlayed: null,
    metadataState: "done",
    playtimeSecs: 0,
    tags: ["rpg"],
    collections: [],
    text: {},
    art: {},
    palette: null,
    sessions: [],
    sessionCount: 0,
    overrides: {},
    importedName: "Breath of Fire IV",
  } as GameDetail;
});

describe("Edit (tela cheia)", () => {
  test("editar nome chama setOverride(id,'name',v)", async () => {
    mount();
    fireEvent.click(await row("Nome"));
    const kb = await waitFor(() => document.querySelector<HTMLElement>(".tv-kb")!);
    const key = (label: string) => [...kb.querySelectorAll("button")].find((b) => b.textContent === label)!;
    fireEvent.click(key("apagar"));
    fireEvent.click(key("OK"));
    await waitFor(() => expect(api.setOverride).toHaveBeenCalledWith(7, "name", "Breath of Fire I"));
  });

  test("editar a desenvolvedora grava a lista pelos termos", async () => {
    mount();
    fireEvent.click(await row("Desenvolvedora"));
    const kb = await waitFor(() => document.querySelector<HTMLElement>(".tv-kb")!);
    const key = (label: string) => [...kb.querySelectorAll("button")].find((b) => b.textContent === label)!;
    fireEvent.click(key(","));
    fireEvent.click(key("X"));
    fireEvent.click(key("OK"));
    await waitFor(() =>
      expect(api.saveGameEdit).toHaveBeenCalledWith(7, { terms: { developers: ["Capcom", "x"] } }),
    );
  });

  test("apagar a descrição volta ao original", async () => {
    mount();
    fireEvent.click(await row("Descrição"));
    const kb = await waitFor(() => document.querySelector<HTMLElement>(".tv-kb")!);
    const del = [...kb.querySelectorAll("button")].find((b) => b.textContent === "apagar")!;
    for (let i = 0; i < 7; i++) fireEvent.click(del);
    fireEvent.click([...kb.querySelectorAll("button")].find((b) => b.textContent === "OK")!);
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(7, { description: null }));
  });

  test("marcar coleção chama addToCollection", async () => {
    mount();
    fireEvent.click(await row("Clássicos"));
    await waitFor(() => expect(api.addToCollection).toHaveBeenCalledWith(3, 7));
  });

  test("desmarcar tag chama untagGame", async () => {
    mount();
    fireEvent.click(await row("rpg"));
    await waitFor(() => expect(api.untagGame).toHaveBeenCalledWith(7, "rpg"));
  });
});
