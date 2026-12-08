import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../../data/i18n";
import type { GameEdit, MetadataPreview } from "../../../data/types";
import { makeEdit } from "./fixture";

let edit: GameEdit;
let preview: MetadataPreview = { rows: [], needsCandidate: [] };

vi.mock("../../../data/api", () => ({
  getGameEdit: vi.fn(async () => edit),
  saveGameEdit: vi.fn(async () => {}),
  listTerms: vi.fn(async (field: string) => (field === "platform" ? ["PC", "PS1"] : [])),
  listTags: vi.fn(async () => ["rpg", "indie"]),
  listCollections: vi.fn(async () => []),
  createCollection: vi.fn(async () => 9),
  renameCollection: vi.fn(async () => {}),
  deleteCollection: vi.fn(async () => {}),
  getGame: vi.fn(async () => ({ id: 1, overrides: {} })),
  setOverride: vi.fn(async () => {}),
  pickFolder: vi.fn(async () => null),
  measureInstallSize: vi.fn(async () => 1536),
  cancelMeasureInstallSize: vi.fn(async () => {}),
  artInfo: vi.fn(async (path: string) => (path.includes("icon") ? [256, 256] : [600, 900])),
  removeArt: vi.fn(async () => {}),
  openMediaFolder: vi.fn(async () => {}),
  pickExe: vi.fn(async () => null),
  pickFile: vi.fn(async () => "X:/xg/Xenogears (Disc 3).cue"),
  testScript: vi.fn(async () => ({ code: 0, output: "olá do script", timedOut: false })),
  fetchMetadataPreview: vi.fn(async () => preview),
  metadataCandidates: vi.fn(async () => [
    { provider: "steamgriddb", providerId: "s1", name: "Hollow Tide", year: null, coverUrl: null, confidence: 1 },
    { provider: "igdb", providerId: "77", name: "Hollow Tide", year: 2005, coverUrl: null, confidence: 1 },
  ]),
  chooseCandidate: vi.fn(async () => {}),
  setArtUrl: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null as string | null),
}));

vi.mock("../../../data/assets", () => ({ assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined) }));

import * as api from "../../../data/api";
import DescriptionEditor from "./DescriptionEditor";
import GameEditDialog from "./GameEditDialog";
import TermPicker from "./TermPicker";
import { buildPatch, draftOf, useEditDraft } from "./useEditDraft";

function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  setLang("pt-BR");
  edit = makeEdit();
  for (const f of Object.values(api)) if (vi.isMockFunction(f)) f.mockClear();
});

describe("useEditDraft", () => {
  it("o patch leva só os campos mudados e null para Voltar ao original", () => {
    const { result } = renderHook(() => useEditDraft(edit));
    expect(result.current.dirty).toBe(false);
    act(() => result.current.set("sortName", "Tide"));
    act(() => result.current.reset("name"));
    act(() => result.current.set("terms.genres", ["RPG", "Ação"]));
    expect(result.current.draft.name).toBe("Hollow Tide");
    expect(result.current.toPatch()).toEqual({
      name: null,
      sortName: "Tide",
      terms: { genres: ["RPG", "Ação"] },
    });
  });

  it("voltar ao original sem edição gravada não manda nada", () => {
    expect(buildPatch(edit, draftOf(edit), new Set(["sortName"]))).toEqual({});
  });

  it("a descrição vai saneada", () => {
    const d = { ...draftOf(edit), description: '<p onclick="x">oi</p><script>1</script>' };
    expect(buildPatch(edit, d, new Set()).description).toBe("<p>oi</p>");
  });
});

describe("GameEditDialog", () => {
  it("fechar com alterações pergunta e Continuar editando mantém o texto", async () => {
    const onClose = vi.fn();
    wrap(<GameEditDialog id={1} onClose={onClose} />);
    const name = await screen.findByLabelText("Nome");
    fireEvent.change(name, { target: { value: "Outro nome" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Descartar alterações?");
    fireEvent.click(screen.getByRole("button", { name: "Continuar editando" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.getByLabelText("Nome")).toHaveValue("Outro nome");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(await screen.findByRole("button", { name: "Descartar" }));
    expect(onClose).toHaveBeenCalled();
    expect(api.saveGameEdit).not.toHaveBeenCalled();
  });

  it("sem alterações, fechar não pergunta", async () => {
    const onClose = vi.fn();
    wrap(<GameEditDialog id={1} onClose={onClose} />);
    await screen.findByLabelText("Nome");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("setas trocam de aba; Esc no Descartar? fecha só a pergunta", async () => {
    const onClose = vi.fn();
    wrap(<GameEditDialog id={1} onClose={onClose} />);
    await screen.findByLabelText("Nome");
    const tabs = screen.getAllByRole("tab");
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveFocus();
    fireEvent.keyDown(tabs[1], { key: "Home" });
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.change(await screen.findByLabelText("Nome"), { target: { value: "Outro" } });
    fireEvent.keyDown(screen.getAllByRole("dialog")[0], { key: "Escape" });
    const ask = await screen.findByRole("alertdialog");
    fireEvent.keyDown(ask, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Salvar com erro vai para a primeira aba com erro", async () => {
    wrap(<GameEditDialog id={1} onClose={() => {}} />);
    const score = await screen.findByLabelText("Nota da usuária");
    fireEvent.change(score, { target: { value: "150" } });
    expect(screen.getByRole("tab", { name: /Geral.*Esta aba tem erro/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByRole("tab", { name: /Geral/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Nota da usuária").closest("[data-invalid]")).not.toBeNull();
    expect(api.saveGameEdit).not.toHaveBeenCalled();
  });

  it("lista de um valor com vários: o erro diz o campo, marca o campo na aba Geral e não salva", async () => {
    wrap(<GameEditDialog id={1} onClose={() => {}} />);
    await screen.findByLabelText("Nome");
    fireEvent.click(screen.getByRole("tab", { name: /Avançado/ }));
    fireEvent.click(screen.getByRole("button", { name: "BAIXAR METADADOS" }));
    preview = {
      rows: [{ field: "terms.platform", current: null, incoming: "PS1, Saturn, PC", source: "igdb", checked: true }],
      needsCandidate: [],
    };
    fireEvent.click(await screen.findByRole("button", { name: "BUSCAR" }));
    fireEvent.click(await screen.findByRole("button", { name: "APLICAR" }));
    // Fechar o painel devolve o foco ao botão dele; o Salvar vem depois, como numa pessoa.
    await waitFor(() => expect(screen.getByRole("button", { name: "BAIXAR METADADOS" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    const field = await screen.findByLabelText("Plataforma");
    expect(screen.getByRole("tab", { name: /Geral/ })).toHaveAttribute("aria-selected", "true");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field.closest("[data-invalid]")).not.toBeNull();
    expect(await screen.findByRole("alert")).toHaveTextContent("Plataforma aceita um valor só");
    await waitFor(() => expect(field).toHaveFocus());
    expect(api.saveGameEdit).not.toHaveBeenCalled();
  });

  it("Salvar manda o patch e fecha", async () => {
    const onClose = vi.fn();
    wrap(<GameEditDialog id={1} onClose={onClose} />);
    fireEvent.click(await screen.findByRole("button", { name: /Voltar ao original: Nome$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.saveGameEdit).toHaveBeenCalledWith(1, { name: null });
  });

  it("Aplicar fica desabilitado sem alterações e habilita ao editar", async () => {
    wrap(<GameEditDialog id={1} onClose={() => {}} />);
    const apply = await screen.findByRole("button", { name: "Aplicar" });
    expect(apply).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Outro nome" } });
    expect(apply).toBeEnabled();
  });

  it("Aplicar salva como o Salvar, mantém a tela aberta e vira a nova base: Cancelar fecha sem perguntar", async () => {
    const onClose = vi.fn();
    wrap(<GameEditDialog id={1} onClose={onClose} />);
    fireEvent.change(await screen.findByLabelText("Nome"), { target: { value: "Outro nome" } });
    vi.mocked(api.saveGameEdit).mockImplementationOnce(async () => {
      const base = makeEdit();
      edit = makeEdit({ general: { ...base.general, name: { source: "Hollow Tide", edited: "Outro nome" } } });
    });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(1, { name: "Outro nome" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Alterações aplicadas.");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Nome")).toHaveValue("Outro nome");
    expect(screen.getByRole("button", { name: "Aplicar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(api.saveGameEdit).toHaveBeenCalledTimes(1);
  });

  it("Aplicar com erro marca o campo, vai para a aba e não salva", async () => {
    wrap(<GameEditDialog id={1} onClose={() => {}} />);
    fireEvent.change(await screen.findByLabelText("Nota da usuária"), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(screen.getByLabelText("Nota da usuária").closest("[data-invalid]")).not.toBeNull();
    expect(api.saveGameEdit).not.toHaveBeenCalled();
  });

  it("Ctrl+S aplica sem fechar", async () => {
    const onClose = vi.fn();
    wrap(<GameEditDialog id={1} onClose={onClose} />);
    const name = await screen.findByLabelText("Nome");
    fireEvent.change(name, { target: { value: "Outro nome" } });
    fireEvent.keyDown(name, { key: "s", ctrlKey: true });
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(1, { name: "Outro nome" }));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("abas Avançado e Instalação", () => {
  async function openTab(name: string) {
    wrap(<GameEditDialog id={1} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("tab", { name: new RegExp(name) }));
  }

  it("0 mostra Não jogado", async () => {
    await openTab("Avançado");
    expect(await screen.findByText("Não jogado")).toBeInTheDocument();
  });

  it("3 h 5 min 7 s vira 11107 s no patch", async () => {
    await openTab("Avançado");
    fireEvent.change(await screen.findByLabelText("Horas"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Minutos"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Segundos"), { target: { value: "7" } });
    expect(screen.queryByText("Não jogado")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(1, { playtimeSecs: 11107 }));
  });

  it("desmarcar Substituir remove o override installed", async () => {
    const base = makeEdit();
    edit = makeEdit({ install: { ...base.install, installed: { source: true, edited: false } } });
    await openTab("Instalação");
    expect(await screen.findByLabelText("Instalado")).not.toBeChecked();
    fireEvent.click(screen.getByLabelText("Substituir"));
    expect(screen.getByLabelText("Instalado")).toBeChecked();
    expect(screen.getByLabelText("Instalado")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(1, { installed: null }));
  });

  it("Calcular grava o tamanho no rascunho", async () => {
    await openTab("Instalação");
    fireEvent.click(await screen.findByRole("button", { name: "CALCULAR" }));
    expect(await screen.findByText(/1[.,]5 KB/)).toBeInTheDocument();
    expect(api.measureInstallSize).toHaveBeenCalledWith("C:/Steam/common/Hollow");
  });

  it("Salvar vai para a primeira aba com erro, mesmo estando em outra", async () => {
    await openTab("Avançado");
    fireEvent.change(await screen.findByLabelText("Manual (link ou arquivo)"), { target: { value: "manual" } });
    fireEvent.click(screen.getByRole("tab", { name: /Instalação/ }));
    await screen.findByLabelText("Pasta de instalação");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByRole("tab", { name: /Avançado/ })).toHaveAttribute("aria-selected", "true");
    expect(api.saveGameEdit).not.toHaveBeenCalled();
  });

  it("Steam: desligar a sincronização grava o override à parte", async () => {
    await openTab("Avançado");
    fireEvent.click(await screen.findByLabelText(/Sincronizar tempo de jogo/));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.setOverride).toHaveBeenCalledWith(1, "steam.sync", "off"));
    expect(api.saveGameEdit).not.toHaveBeenCalled();
  });
});

describe("abas Mídia e Links", () => {
  const twoLinks = [
    { name: "Site", url: "https://a.example" },
    { name: "Wiki", url: "https://b.example" },
  ];
  async function openTab(name: string) {
    wrap(<GameEditDialog id={1} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("tab", { name: new RegExp(name) }));
  }

  it("ícone 256x256 mostra a resolução em vermelho; 512x512 não", async () => {
    edit = makeEdit({
      media: {
        art: { icon: { path: "C:/m/icon.png", thumbPath: null }, cover: { path: "C:/m/cover.png", thumbPath: null } },
        user: [],
        hidden: [],
      },
    });
    await openTab("Mídia");
    expect(await screen.findByText("256x256")).toHaveAttribute("data-low", "true");
    expect(await screen.findByText("600x900")).not.toHaveAttribute("data-low");
  });

  it("o banner da tela cheia tem o cartão dele, com a resolução esperada", async () => {
    edit = makeEdit();
    await openTab("Mídia");
    const banner = await screen.findByRole("region", { name: "Banner" });
    expect(banner).toHaveTextContent("Esperada: 460x215 px");
  });

  it("subir troca a ordem no rascunho", async () => {
    edit = makeEdit({ links: twoLinks });
    await openTab("Links");
    fireEvent.click(await screen.findByRole("button", { name: "Subir o link 2" }));
    expect(screen.getByLabelText("Nome do link 1")).toHaveValue("Wiki");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(1, { links: [twoLinks[1], twoLinks[0]] }));
  });

  it("remover link sai do patch", async () => {
    edit = makeEdit({ links: twoLinks });
    await openTab("Links");
    fireEvent.click(await screen.findByRole("button", { name: "Remover o link 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(1, { links: [twoLinks[1]] }));
  });

  it("link sem endereço marca erro na aba", async () => {
    await openTab("Links");
    fireEvent.click(await screen.findByRole("button", { name: "ADICIONAR LINK" }));
    expect(screen.getByRole("tab", { name: /Links.*Esta aba tem erro/ })).toBeInTheDocument();
  });
});

describe("abas Ações e Scripts", () => {
  async function openTab(name: string) {
    wrap(<GameEditDialog id={1} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("tab", { name: new RegExp(name) }));
  }
  const action = (tracking: "none" | "default") => ({
    id: 3, name: "Jogo", isPlay: true, kind: "file" as const, tracking, path: "C:/j/jogo.exe", args: "", workdir: "",
  });
  const withActions = (tracking: "none" | "default") => {
    const base = makeEdit();
    return makeEdit({
      actions: { ...base.actions, list: [action(tracking)], companions: [{ path: "C:/t/trainer.exe", args: "", closeOnExit: true }] },
    });
  };

  it("Testar script mostra código e saída", async () => {
    await openTab("Scripts");
    fireEvent.change(await screen.findByLabelText("Antes de iniciar"), { target: { value: "echo oi" } });
    fireEvent.click(screen.getAllByRole("button", { name: "TESTAR SCRIPT" })[0]);
    expect(await screen.findByText("Código de saída: 0")).toBeInTheDocument();
    expect(screen.getByText("olá do script")).toBeInTheDocument();
    expect(api.testScript).toHaveBeenCalledWith(1, "pre", "echo oi");
  });

  it("rastreio Nenhum mostra o aviso ao lado de fechar ao sair", async () => {
    edit = withActions("none");
    await openTab("Ações");
    expect(await screen.findByLabelText("Fechar ao sair do jogo")).toBeChecked();
    expect(screen.getByRole("note")).toHaveTextContent("rastreio Nenhum");
  });

  it("com rastreio, sem aviso; mudar para Nenhum faz o aviso aparecer", async () => {
    edit = withActions("default");
    await openTab("Ações");
    await screen.findByLabelText("Fechar ao sair do jogo");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Rastreio da ação 1"), { target: { value: "none" } });
    expect(screen.getByRole("note")).toBeInTheDocument();
  });

  const rom = (discs: string[]) => {
    const base = makeEdit();
    const spec = { kind: "emulator" as const, rom: discs[0] ?? "X:/xg/Xenogears.cue", profile: null, platform: "PS1", discs };
    return makeEdit({ actions: { ...base.actions, integration: { source: spec, edited: null } } });
  };

  it("jogo de vários discos: a lista reordena, remove e adiciona, e Salvar grava os discos na ação da loja", async () => {
    edit = rom(["X:/xg/Xenogears (Disc 1).cue", "X:/xg/Xenogears (Disc 2).cue"]);
    await openTab("Ações");
    const list = await screen.findByRole("list", { name: "Discos" });
    expect(list).toHaveTextContent("Disco 1X:/xg/Xenogears (Disc 1).cue");
    fireEvent.click(screen.getByRole("button", { name: "Descer Disco 1" }));
    fireEvent.click(screen.getByRole("button", { name: "ADICIONAR DISCO" }));
    await waitFor(() => expect(screen.getByRole("list", { name: "Discos" })).toHaveTextContent("Disc 3"));
    fireEvent.click(screen.getByRole("button", { name: "Remover Disco 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(api.saveGameEdit).toHaveBeenCalledWith(1, {
        launch: {
          kind: "emulator",
          // O primeiro da lista é o que o emulador abre: a ROM acompanha.
          rom: "X:/xg/Xenogears (Disc 2).cue",
          profile: null,
          platform: "PS1",
          discs: ["X:/xg/Xenogears (Disc 2).cue", "X:/xg/Xenogears (Disc 1).cue"],
        },
      }),
    );
  });

  it("o último disco não sai da lista", async () => {
    edit = rom(["X:/xg/Xenogears (Disc 1).cue", "X:/xg/Xenogears (Disc 2).cue"]);
    await openTab("Ações");
    fireEvent.click(await screen.findByRole("button", { name: "Remover Disco 2" }));
    const last = screen.getByRole("button", { name: "Remover Disco 1" });
    expect(last).toBeDisabled();
    expect(last).toHaveAttribute("title", "O jogo precisa de pelo menos um disco.");
  });

  it("jogo de um disco só não mostra a lista de discos", async () => {
    edit = rom([]);
    await openTab("Ações");
    expect(await screen.findByText(/PS1 · X:\/xg\/Xenogears\.cue/)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Discos" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ADICIONAR DISCO" })).not.toBeInTheDocument();
  });

  it("comando da loja inválido marca a aba e não salva", async () => {
    await openTab("Ações");
    fireEvent.change(await screen.findByRole("textbox", { name: "URI" }), { target: { value: "" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Informe a URI.");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByRole("tab", { name: /Ações.*Esta aba tem erro/ })).toBeInTheDocument();
    expect(api.saveGameEdit).not.toHaveBeenCalled();
  });
});

function Picker({ single }: { single?: boolean }) {
  const [v, setV] = useState<string[]>(["PC"]);
  return <TermPicker label="Plataforma" suggestions={["PC", "PS1"]} single={single} value={v} onChange={setV} />;
}

describe("TermPicker", () => {
  it("+ cria e seleciona", () => {
    render(<Picker />);
    fireEvent.change(screen.getByLabelText("Plataforma"), { target: { value: "Switch" } });
    fireEvent.click(screen.getByRole("button", { name: /Criar/ }));
    expect(screen.getByText("Switch")).toBeInTheDocument();
    expect(screen.getByText("PC")).toBeInTheDocument();
  });

  it("lista de um valor troca em vez de somar", async () => {
    render(<Picker single />);
    fireEvent.change(screen.getByLabelText("Plataforma"), { target: { value: "PS1" } });
    expect(screen.getByText("PS1")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("PC")).not.toBeInTheDocument());
  });
});

describe("DescriptionEditor", () => {
  it("alternar HTML ↔ Formatado preserva o conteúdo", () => {
    function Host() {
      const [v, setV] = useState("");
      return <DescriptionEditor id="d" label="Descrição" value={v} onChange={setV} />;
    }
    render(<Host />);
    const html = "<p><b>oi</b> mundo</p>";
    fireEvent.click(screen.getByRole("radio", { name: "HTML" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Descrição" }), { target: { value: html } });
    fireEvent.click(screen.getByRole("radio", { name: "Formatado" }));
    expect(screen.getByRole("textbox", { name: "Descrição" }).innerHTML).toBe(html);
    fireEvent.click(screen.getByRole("radio", { name: "HTML" }));
    expect(screen.getByRole("textbox", { name: "Descrição" })).toHaveValue(html);
  });
});

describe("Baixar metadados", () => {
  const rows: MetadataPreview["rows"] = [
    { field: "terms.genres", current: null, incoming: "Ação, Aventura", source: "igdb", checked: true },
    { field: "criticScore", current: null, incoming: "88", source: "igdb", checked: true },
    { field: "description", current: "velha", incoming: "nova", source: "igdb", checked: false },
  ];

  async function openPanel() {
    wrap(<GameEditDialog id={1} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "BAIXAR METADADOS" }));
    fireEvent.click(await screen.findByRole("button", { name: "BUSCAR" }));
  }

  it("Aplicar leva só as linhas marcadas para o rascunho", async () => {
    preview = { rows, needsCandidate: [] };
    await openPanel();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Nota da crítica (IGDB)" }));
    fireEvent.click(screen.getByRole("button", { name: "APLICAR" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(1, { terms: { genres: ["Ação", "Aventura"] } }));
  });

  it("o nome da fonte aparece na prévia, marcado, e vai para o rascunho (vale a edição à mão)", async () => {
    preview = {
      rows: [{ field: "name", current: "Hollow Tide Ed.", incoming: "Hollow Tide: Remastered", source: "igdb", checked: true }],
      needsCandidate: [],
    };
    await openPanel();
    expect(await screen.findByRole("checkbox", { name: "Nome (IGDB)" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "APLICAR" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.saveGameEdit).toHaveBeenCalledWith(1, { name: "Hollow Tide: Remastered" }));
  });

  it("nada é gravado antes do Salvar", async () => {
    preview = { rows, needsCandidate: [] };
    await openPanel();
    fireEvent.click(await screen.findByRole("button", { name: "APLICAR" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Baixar metadados" })).toBeNull());
    expect(api.saveGameEdit).not.toHaveBeenCalled();
  });

  it("a arte aplicada vale na hora: aparece na aba Mídia sem Salvar nem reabrir", async () => {
    preview = {
      rows: [{ field: "art.cover", current: null, incoming: "https://x.example/c.png", source: "igdb", checked: true }],
      needsCandidate: [],
    };
    vi.mocked(api.setArtUrl).mockImplementationOnce(async () => {
      edit = makeEdit({ media: { art: { cover: { path: "C:/m/cover.png", thumbPath: null } }, user: ["cover"], hidden: [] } });
    });
    await openPanel();
    fireEvent.click(await screen.findByRole("button", { name: "APLICAR" }));
    await waitFor(() => expect(api.setArtUrl).toHaveBeenCalledWith(1, "cover", "https://x.example/c.png"));
    fireEvent.click(screen.getByRole("tab", { name: /Mídia/ }));
    const cover = await screen.findByRole("region", { name: "Capa" });
    await waitFor(() => expect(cover.querySelector("img")).toHaveAttribute("src", "asset://C:/m/cover.png"));
    expect(api.saveGameEdit).not.toHaveBeenCalled();
  });

  it("fonte sem candidato: o escolhido volta para a prévia, sem gravar, e as linhas aparecem", async () => {
    preview = { rows: [], needsCandidate: ["igdb"] };
    await openPanel();
    const pick = await screen.findAllByRole("button", { name: "ESCOLHER Hollow Tide" });
    expect(pick).toHaveLength(1); // só os candidatos da fonte que pediu escolha
    preview = { rows, needsCandidate: [] };
    fireEvent.click(pick[0]);
    expect(await screen.findByRole("checkbox", { name: "Nota da crítica (IGDB)" })).toBeInTheDocument();
    expect(api.fetchMetadataPreview).toHaveBeenLastCalledWith(1, expect.any(Array), { igdb: "77" });
    expect(api.chooseCandidate).not.toHaveBeenCalled();
    expect(screen.queryByTestId("candidates-dialog")).toBeNull();
  });

  it("respeita fonte desligada nas configurações ao abrir Baixar metadados automaticamente", async () => {
    vi.mocked(api.getSetting).mockImplementation(async (key: string) =>
      key === "metadata.order.text" || key === "metadata.order.art" ? "-igdb" : null,
    );
    preview = {
      rows: [{ field: "art.cover", current: null, incoming: "https://x.example/c.png", source: "steamgriddb", checked: true }],
      needsCandidate: [],
    };
    wrap(<GameEditDialog id={1} open={{ meta: "missing" }} onClose={() => {}} />);
    await waitFor(() => expect(api.fetchMetadataPreview).toHaveBeenCalledWith(1, ["steam", "steamgriddb"], {}));
    expect(screen.getByRole("checkbox", { name: "IGDB" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "SteamGridDB" })).toBeChecked();
  });
});
