import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ContextMenu, { cleanEntries, placeMenu, type MenuEntry } from "./ContextMenu";

describe("cleanEntries", () => {
  it("tira ausentes e separadores sobrando", () => {
    const a = { label: "A" };
    const b = { label: "B" };
    expect(cleanEntries(["-", false, a, "-", null, "-", b, "-", undefined])).toEqual([a, "-", b]);
  });
  it("tira o item cujo submenu fica vazio", () => {
    const a = { label: "A" };
    expect(cleanEntries([a, "-", { label: "Pasta", sub: [false, "-"] }])).toEqual([a]);
  });
});

describe("placeMenu", () => {
  it("abre no ponto quando cabe", () => {
    expect(placeMenu(100, 100, 200, 300, 1280, 800)).toEqual({ left: 100, top: 100 });
  });
  it("vira para a esquerda e para cima perto das bordas", () => {
    expect(placeMenu(1200, 700, 200, 300, 1280, 800)).toEqual({ left: 1000, top: 400 });
  });
  it("submenu sem espaço à direita abre à esquerda do pai", () => {
    expect(placeMenu(1150, 100, 200, 100, 1280, 800, 950)).toEqual({ left: 750, top: 100 });
  });
  it("janela baixa: encosta na margem de cima (o menu rola)", () => {
    expect(placeMenu(100, 300, 200, 900, 1280, 640)).toEqual({ left: 100, top: 8 });
  });
});

function setup() {
  const onClose = vi.fn();
  const pick = vi.fn();
  const sub1 = vi.fn();
  const entries: MenuEntry[] = [
    { label: "Jogar", onSelect: () => pick("play") },
    { label: "Bloqueado", disabled: true, onSelect: () => pick("blocked") },
    { label: "Pasta", sub: [{ label: "Instalação", onSelect: sub1 }, { label: "Saves" }] },
    "-",
    { label: "Remover", danger: true, onSelect: () => pick("remove") },
  ];
  render(<ContextMenu x={10} y={10} entries={entries} label="Ações" onClose={onClose} />);
  const menu = screen.getByRole("menu", { name: "Ações" });
  const key = (k: string) => fireEvent.keyDown(document.activeElement ?? menu, { key: k });
  return { onClose, pick, sub1, menu, key };
}

describe("ContextMenu", () => {
  it("foca o primeiro item e anda com setas, Home e End", () => {
    const { key } = setup();
    expect(document.activeElement).toHaveTextContent("Jogar");
    key("ArrowDown");
    expect(document.activeElement).toHaveTextContent("Bloqueado");
    key("End");
    expect(document.activeElement).toHaveTextContent("Remover");
    key("ArrowDown");
    expect(document.activeElement).toHaveTextContent("Jogar");
    key("ArrowUp");
    expect(document.activeElement).toHaveTextContent("Remover");
    key("Home");
    expect(document.activeElement).toHaveTextContent("Jogar");
  });

  it("→ abre o submenu, ← volta ao dono e Esc fecha devolvendo o foco", () => {
    const { key, onClose } = setup();
    key("ArrowDown");
    key("ArrowDown");
    key("ArrowRight");
    expect(screen.getByRole("menu", { name: "Pasta" })).toBeInTheDocument();
    expect(document.activeElement).toHaveTextContent("Instalação");
    key("ArrowLeft");
    expect(screen.queryByRole("menu", { name: "Pasta" })).toBeNull();
    expect(document.activeElement).toHaveTextContent("Pasta");
    key("Escape");
    expect(onClose).toHaveBeenCalledWith(true);
  });

  it("Enter escolhe, fecha antes e roda a ação; item bloqueado não faz nada", () => {
    const { key, onClose, pick } = setup();
    key("ArrowDown");
    key("Enter");
    expect(pick).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    key("End");
    key("Enter");
    expect(onClose).toHaveBeenCalledWith(true);
    expect(pick).toHaveBeenCalledWith("remove");
  });

  it("item do submenu escolhido pelo teclado roda", () => {
    const { key, sub1 } = setup();
    key("ArrowDown");
    key("ArrowDown");
    key("ArrowRight");
    key("Enter");
    expect(sub1).toHaveBeenCalled();
  });

  it("Tab fecha e devolve o foco; clique fora fecha sem devolver", () => {
    const { key, onClose } = setup();
    key("Tab");
    expect(onClose).toHaveBeenLastCalledWith(true);
    act(() => {
      fireEvent.mouseDown(document.body);
    });
    expect(onClose).toHaveBeenLastCalledWith(false);
  });

  it("marca papéis e estados para leitores de tela", () => {
    render(
      <ContextMenu
        x={0}
        y={0}
        label="M"
        onClose={() => {}}
        entries={[
          { label: "Fav", checked: true },
          { label: "60", checked: false, radio: true },
          { label: "Nada", disabled: true },
        ]}
      />,
    );
    expect(screen.getByRole("menuitemcheckbox", { name: "Fav" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menuitemradio", { name: "60" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("menuitem", { name: "Nada" })).toHaveAttribute("aria-disabled", "true");
  });
});
