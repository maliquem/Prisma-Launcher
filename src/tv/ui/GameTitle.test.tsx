import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../data/assets", () => ({ assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined) }));
vi.mock("../../ui/useTrimmedLogo", () => ({
  useTrimmedLogo: (s?: string) => (s?.includes("pendente") ? null : s ? `${s}#trim` : s),
}));

import { GameTitle } from "./GameTitle";

describe("GameTitle", () => {
  it("usa o logo recortado, com o nome no alt", () => {
    render(<GameTitle logo={{ path: "l.png" } as never} name="Final Fantasy IX" />);
    expect(screen.getByRole("img", { name: "Final Fantasy IX" })).toHaveAttribute("src", "asset://l.png#trim");
  });

  it("sem logo mostra o nome", () => {
    render(<GameTitle name="Final Fantasy IX" />);
    expect(screen.getByText("Final Fantasy IX")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("recorte pendente não mostra o original: só o nome para leitor de tela", () => {
    render(<GameTitle logo={{ path: "pendente.png" } as never} name="Final Fantasy IX" />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("Final Fantasy IX")).toHaveClass("sr-only");
  });
});
