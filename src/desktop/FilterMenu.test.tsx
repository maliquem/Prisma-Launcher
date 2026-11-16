import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { setLang } from "../data/i18n";
import { FilterList, pillText, SEARCH_FROM, type FilterOption } from "./FilterMenu";

const opts = (names: string[]): FilterOption[] =>
  names.map((n, i) => ({ value: n, label: n, count: i + 1 }));

function Harness({ options }: { options: FilterOption[] }) {
  const [sel, setSel] = useState<string[]>([]);
  return (
    <>
      <FilterList label="Gênero" options={options} selected={sel} onChange={setSel} autoFocus />
      <output data-testid="sel">{sel.join(",")}</output>
    </>
  );
}
const sel = () => screen.getByTestId("sel").textContent;

describe("FilterMenu", () => {
  beforeEach(() => setLang("pt-BR"));

  it("pílula resume a escolha", () => {
    const o = opts(["JRPG", "Ação"]);
    expect(pillText("Gênero", o, [])).toBe("Gênero");
    expect(pillText("Gênero", o, ["JRPG"])).toBe("Gênero: JRPG");
    expect(pillText("Gênero", o, ["JRPG", "Ação"])).toBe("Gênero: JRPG +1");
  });

  it("mostra a contagem e marca com clique; Limpar grupo zera", () => {
    render(<Harness options={opts(["JRPG", "Ação"])} />);
    const acao = screen.getByRole("option", { name: /Ação/ });
    expect(acao).toHaveTextContent("2");
    fireEvent.click(acao);
    expect(acao).toHaveAttribute("aria-selected", "true");
    expect(sel()).toBe("Ação");
    fireEvent.click(screen.getByRole("button", { name: "Limpar grupo" }));
    expect(sel()).toBe("");
  });

  it("sem busca: setas, Home/End, Espaço/Enter e letra inicial", () => {
    render(<Harness options={opts(["Ação", "Corrida", "JRPG"])} />);
    const [a, , j] = screen.getAllByRole("option");
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(document.activeElement).toBe(a);
    fireEvent.keyDown(a, { key: "End" });
    expect(document.activeElement).toBe(j);
    fireEvent.keyDown(j, { key: " " });
    expect(sel()).toBe("JRPG");
    fireEvent.keyDown(j, { key: "Home" });
    fireEvent.keyDown(a, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(sel()).toBe("JRPG,Corrida");
    fireEvent.keyDown(document.activeElement!, { key: "a" });
    expect(document.activeElement).toBe(a);
  });

  it("com muitas opções: busca, letras vão para ela e Só estes", () => {
    const names = Array.from({ length: SEARCH_FROM + 1 }, (_, i) => `Gen${i}`);
    render(<Harness options={opts([...names, "Ação"])} />);
    const search = screen.getByRole("searchbox");
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: "gen" } });
    expect(screen.getAllByRole("option")).toHaveLength(SEARCH_FROM + 1);
    fireEvent.keyDown(search, { key: "ArrowDown" });
    const first = screen.getAllByRole("option")[0];
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: " " });
    expect(sel()).toBe("Gen0");
    fireEvent.keyDown(first, { key: "1" });
    expect(document.activeElement).toBe(search);
    expect(search).toHaveValue("gen1");
    fireEvent.click(screen.getByRole("button", { name: "Só estes" }));
    expect(sel()).toBe("Gen1");
    fireEvent.change(search, { target: { value: "acao" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText("Nada encontrado")).toBeInTheDocument();
  });
});
