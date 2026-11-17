import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { overlayMenu } from "./nav";
import { PadSelect } from "./PadSelect";

const OPTS = [
  { value: "off", label: "Desligado" },
  { value: "compact", label: "Compacto" },
  { value: "full", label: "Completo" },
];

function setup(onChange = vi.fn()) {
  render(<PadSelect label="Medidor" value="off" options={OPTS} onChange={onChange} />);
  return { onChange, row: screen.getByRole("button", { name: /Medidor/ }) };
}

describe("lista do overlay", () => {
  it("A abre, o direcional anda, A confirma", () => {
    const { onChange, row } = setup();
    fireEvent.click(row);
    expect(screen.getByRole("listbox")).toBeTruthy();
    act(() => overlayMenu.act?.("down"));
    act(() => overlayMenu.act?.("down"));
    act(() => overlayMenu.act?.("down")); // para no fim
    act(() => overlayMenu.act?.("confirm"));
    expect(onChange).toHaveBeenCalledWith("full");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(overlayMenu.act).toBeNull();
  });

  it("B fecha sem mudar", () => {
    const { onChange, row } = setup();
    fireEvent.click(row);
    act(() => overlayMenu.act?.("down"));
    act(() => overlayMenu.act?.("back"));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("teclado: setas e Enter", () => {
    const { onChange, row } = setup();
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: "ArrowDown" });
    fireEvent.keyDown(row, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("compact");
  });

  it("clique escolhe; clique fora fecha", () => {
    const { onChange, row } = setup();
    fireEvent.click(row);
    fireEvent.click(screen.getByRole("option", { name: /Compacto/ }));
    expect(onChange).toHaveBeenCalledWith("compact");
    fireEvent.click(row);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
