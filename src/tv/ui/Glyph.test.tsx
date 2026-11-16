import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { PadKindProvider } from "../input/useInput";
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
});
