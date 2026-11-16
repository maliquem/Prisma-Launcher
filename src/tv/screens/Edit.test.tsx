import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameDetail, GameEdit } from "../../data/types";
import { makeEdit } from "../../desktop/edit/game/fixture";

let detail: GameDetail;
let edit: GameEdit;
vi.mock("../../data/api", () => ({
  getGame: vi.fn(async () => detail),
  listGames: vi.fn(async () => []),
  listTags: vi.fn(async () => ["rpg", "coop"]),
  listCollections: vi.fn(async () => [{ id: 3, name: "Clássicos", gameCount: 0 }]),
  setOverride: vi.fn(async () => {}),
  getGameEdit: vi.fn(async () => edit),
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

/** Abre a linha, aperta as teclas na ordem e OK. */
async function type(label: string, keys: string[]) {
  fireEvent.click(await row(label));
  const kb = await waitFor(() => document.querySelector<HTMLElement>(".tv-kb")!);
  for (const k of [...keys, "OK"]) fireEvent.click([...kb.querySelectorAll("button")].find((b) => b.textContent === k)!);
}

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
  edit = makeEdit();
  edit.general.terms.developers = { source: ["Capcom"], edited: null };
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
  test("nenhuma chave de tradução aparece crua", async () => {
    mount();
    await row("Desenvolvedoras");
    expect(document.body.textContent).not.toMatch(/(edit|gameEdit|tv).[a-zA-Z]/);
  });

  test("editar o nome grava pelo patch", async () => {
    mount();
    await type("Nome", ["apagar"]);
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(7, { name: "Hollow Tide Ed" }));
  });

  test("plataforma é um termo e mostra o valor", async () => {
    mount();
    expect((await row("Plataforma")).textContent).toContain("PC");
  });

  test("editar a desenvolvedora grava a lista pelos termos", async () => {
    mount();
    await type("Desenvolvedoras", [",", "X"]);
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(7, { terms: { developers: ["Capcom", "x"] } }));
  });

  test("apagar a descrição volta ao original", async () => {
    mount();
    await type("Descrição", Array(7).fill("apagar"));
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(7, { description: null }));
  });

  test("nota da crítica vira número", async () => {
    mount();
    await type("Nota da crítica", ["apagar", "apagar", "8", "0"]);
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(7, { criticScore: 80 }));
  });

  test("tempo de jogo em h:mm", async () => {
    mount();
    await type("Tempo de jogo", ["apagar", "apagar", "apagar", "apagar", "1", "2", ":", "3", "0"]);
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(7, { playtimeSecs: 45000 }));
  });

  test("adicionar link pede nome e endereço", async () => {
    mount();
    await type("Adicionar link", ["W", "I", "K", "I"]);
    const kb = await waitFor(() => document.querySelector<HTMLElement>(".tv-kb")!);
    for (const k of ["A", "OK"]) fireEvent.click([...kb.querySelectorAll("button")].find((b) => b.textContent === k)!);
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(7, { links: [{ name: "wiki", url: "a" }] }));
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
