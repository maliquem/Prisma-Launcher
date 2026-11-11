import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../data/i18n";
import DialogFrame from "./DialogFrame";

beforeEach(() => setLang("pt-BR"));

function frame(onClose = vi.fn()) {
  render(
    <DialogFrame title="Editar" onClose={onClose}>
      <input aria-label="Nome" />
      <button type="button">Salvar</button>
    </DialogFrame>,
  );
  return { onClose, dialog: screen.getByRole("dialog") };
}

describe("DialogFrame: armadilha de foco", () => {
  it("Tab e Shift+Tab giram entre os controles do diálogo", () => {
    const { dialog } = frame();
    const close = screen.getByRole("button", { name: "Fechar" });
    const save = screen.getByRole("button", { name: "Salvar" });
    expect(screen.getByLabelText("Nome")).toHaveFocus();
    save.focus();
    fireEvent.keyDown(save, { key: "Tab" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(save).toHaveFocus();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("foco que cai no nada volta para o diálogo, e Esc continua fechando", async () => {
    const { dialog, onClose } = frame();
    (document.activeElement as HTMLElement).blur();
    await waitFor(() => expect(dialog).toHaveFocus());
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
