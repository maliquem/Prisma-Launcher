import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../data/i18n";

vi.mock("../data/api", () => ({
  bugReport: vi.fn(),
  openExternal: vi.fn(async () => {}),
}));

import * as api from "../data/api";
import BugReportDialog from "./BugReportDialog";

beforeEach(() => {
  setLang("pt-BR");
  vi.mocked(api.bugReport).mockReset().mockResolvedValue({ url: "https://github.com/x", full: "tudo", cut: false });
  vi.mocked(api.openExternal).mockClear();
});

describe("BugReportDialog", () => {
  it("só abre o relatório com o que aconteceu escrito, e avisa que a página é pública", () => {
    render(<BugReportDialog onClose={vi.fn()} />);
    expect(screen.getByText(/A página do GitHub é pública/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir no GitHub" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/O que aconteceu/), { target: { value: "A grade ficou vazia" } });
    expect(screen.getByRole("button", { name: "Abrir no GitHub" })).toBeEnabled();
  });

  it("monta o relatório, abre o endereço no navegador e fecha", async () => {
    const onClose = vi.fn();
    render(<BugReportDialog onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/O que aconteceu/), { target: { value: "A grade ficou vazia" } });
    fireEvent.change(screen.getByLabelText(/Passos/), { target: { value: "Abrir a Biblioteca" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Abrir no GitHub" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.bugReport).toHaveBeenCalledWith({
      area: "Biblioteca",
      what: "A grade ficou vazia",
      steps: "Abrir a Biblioteca",
      photo: true,
      lang: "pt-BR",
    });
    expect(api.openExternal).toHaveBeenCalledWith("https://github.com/x");
  });

  it("texto cortado: copia o relatório inteiro e abre o endereço", async () => {
    vi.mocked(api.bugReport).mockResolvedValue({ url: "https://github.com/x", full: "tudo", cut: true });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onClose = vi.fn();
    render(<BugReportDialog onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/O que aconteceu/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Abrir no GitHub" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writeText).toHaveBeenCalledWith("tudo");
    expect(api.openExternal).toHaveBeenCalledWith("https://github.com/x");
  });

  it("erro do comando aparece no diálogo, que continua aberto", async () => {
    vi.mocked(api.bugReport).mockRejectedValue({ code: "io", params: { message: "x" } });
    const onClose = vi.fn();
    render(<BugReportDialog onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/O que aconteceu/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Abrir no GitHub" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(api.openExternal).not.toHaveBeenCalled();
  });
});
