import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEffect, type ReactNode } from "react";
import { MAX_TOASTS, ToastProvider, useToast, type ToastOptions } from "./Toast";
import { useConfirm } from "../desktop/edit/ConfirmDialog";

function Shower({ msg, opts }: { msg: string; opts?: ToastOptions }) {
  const toast = useToast();
  useEffect(() => {
    toast.show(msg, opts);
  }, [toast, msg, opts]);
  return null;
}

// Sem a animação de saída: o aviso some do DOM assim que sai da lista.
vi.mock("motion/react", async (orig) => ({
  ...(await orig<typeof import("motion/react")>()),
  AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

afterEach(() => {
  vi.useRealTimers();
});

describe("Toast", () => {
  it("erro fica até fechar; info some sozinho", async () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Shower msg="falhou" opts={{ tone: "error" }} />
        <Shower msg="feito" />
      </ToastProvider>,
    );
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.queryByText("feito")).toBeNull();
    expect(screen.getByText("falhou")).toBeInTheDocument();
  });

  it("a pilha tem teto: o erro mais antigo sai", () => {
    render(
      <ToastProvider>
        {Array.from({ length: MAX_TOASTS + 2 }, (_, i) => (
          <Shower key={i} msg={`erro ${i}`} opts={{ tone: "error" }} />
        ))}
      </ToastProvider>,
    );
    expect(screen.queryByText("erro 0")).toBeNull();
    expect(screen.queryByText("erro 1")).toBeNull();
    expect(screen.getByText(`erro ${MAX_TOASTS + 1}`)).toBeInTheDocument();
  });

  it("ação roda e fecha o aviso", () => {
    const undo = vi.fn();
    render(
      <ToastProvider>
        <Shower msg="removido" opts={{ action: { label: "Desfazer", onClick: undo } }} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    expect(undo).toHaveBeenCalledOnce();
  });

  it("o tempo para com o ponteiro em cima", async () => {
    vi.useFakeTimers();
    const { container } = render(
      <ToastProvider>
        <Shower msg="feito" />
      </ToastProvider>,
    );
    const stack = container.querySelector(".toasts")!;
    fireEvent.mouseEnter(stack);
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.getByText("feito")).toBeInTheDocument();
    fireEvent.mouseLeave(stack);
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.queryByText("feito")).toBeNull();
  });
});

function Asker({ onAnswer }: { onAnswer: (ok: boolean) => void }) {
  const [confirm, dialog] = useConfirm();
  return (
    <>
      <button onClick={async () => onAnswer(await confirm({ title: "Remover?", confirmLabel: "Remover" }))}>
        abrir
      </button>
      {dialog}
    </>
  );
}

describe("useConfirm", () => {
  it("Cancelar começa com foco e devolve falso; Remover devolve verdadeiro", async () => {
    const onAnswer = vi.fn();
    render(<Asker onAnswer={onAnswer} />);
    fireEvent.click(screen.getByText("abrir"));
    const cancel = await screen.findByRole("button", { name: /cancel/i });
    expect(cancel).toHaveFocus();
    fireEvent.click(cancel);
    await vi.waitFor(() => expect(onAnswer).toHaveBeenLastCalledWith(false));

    fireEvent.click(screen.getByText("abrir"));
    fireEvent.click(await screen.findByRole("button", { name: "Remover" }));
    await vi.waitFor(() => expect(onAnswer).toHaveBeenLastCalledWith(true));
  });

  it("Esc cancela", async () => {
    const onAnswer = vi.fn();
    render(<Asker onAnswer={onAnswer} />);
    fireEvent.click(screen.getByText("abrir"));
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
    await vi.waitFor(() => expect(onAnswer).toHaveBeenLastCalledWith(false));
  });
});
