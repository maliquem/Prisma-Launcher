import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { InputProvider, PadKindProvider } from "../input/useInput";
import { Glyph } from "./Glyph";
import { HintBar } from "./HintBar";

describe("Glyph", () => {
  test("Glyph segue o controle", () => {
    const { rerender } = render(
      <PadKindProvider value="xbox">
        <Glyph action="filters" />
      </PadKindProvider>,
    );
    expect(screen.getByLabelText("Y")).toBeInTheDocument();
    rerender(
      <PadKindProvider value="nin">
        <Glyph action="filters" />
      </PadKindProvider>,
    );
    expect(screen.getByLabelText("X")).toBeInTheDocument();
    rerender(
      <PadKindProvider value="ps">
        <Glyph action="filters" />
      </PadKindProvider>,
    );
    expect(screen.getByLabelText("△")).toBeInTheDocument();
  });

  test("HintBar mostra rótulos e o controle em uso", () => {
    render(
      <PadKindProvider value="ps">
        <HintBar items={[["confirm", "Jogar"], ["lbrb", "Seções"]]} />
      </PadKindProvider>,
    );
    expect(screen.getByText("Jogar")).toBeInTheDocument();
    expect(screen.getByLabelText("✕")).toBeInTheDocument();
    expect(screen.getByLabelText("L1")).toBeInTheDocument();
    expect(screen.getByText(/PlayStation/)).toBeInTheDocument();
  });

  test("clicar numa dica aperta o botão dela; no par, cada ícone é o seu", () => {
    const onAction = vi.fn();
    render(
      <InputProvider onAction={onAction}>
        <HintBar items={[["back", "Voltar"], ["confirm", "Jogar"], ["lbrb", "Seções"]]} />
      </InputProvider>,
    );
    fireEvent.click(screen.getByText("Voltar"));
    fireEvent.click(screen.getByLabelText("A"));
    fireEvent.click(screen.getByLabelText("RB"));
    fireEvent.click(screen.getByText("Seções"));
    expect(onAction.mock.calls.map(([a]) => a)).toEqual(["back", "confirm", "next"]);
  });
});
