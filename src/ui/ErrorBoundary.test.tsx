import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../data/i18n";
import ErrorBoundary from "./ErrorBoundary";

function Boom(): never {
  throw new Error("cap is undefined");
}

describe("ErrorBoundary", () => {
  afterEach(() => vi.restoreAllMocks());

  it("erro de render mostra a mensagem traduzida e recarrega no botão", () => {
    setLang("pt-BR");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onReload = vi.fn();
    render(
      <ErrorBoundary onReload={onReload}>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByTestId("app-crash")).toHaveTextContent("Erro inesperado.");
    fireEvent.click(screen.getByRole("button", { name: "Recarregar" }));
    expect(onReload).toHaveBeenCalled();
  });

  it("sem erro, mostra os filhos", () => {
    render(
      <ErrorBoundary>
        <p>ok</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText("ok")).toBeInTheDocument();
    expect(screen.queryByTestId("app-crash")).toBeNull();
  });
});
