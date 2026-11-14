import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Popover from "./Popover";
import Segmented from "./Segmented";
import Tooltip from "./Tooltip";

afterEach(() => vi.useRealTimers());

function Seg() {
  const [v, setV] = useState<"a" | "b" | "c">("a");
  return (
    <Segmented
      label="Modo"
      value={v}
      onChange={setV}
      options={[
        { value: "a", label: "A" },
        { value: "b", label: "B" },
        { value: "c", label: "C" },
      ]}
    />
  );
}

describe("Segmented", () => {
  it("marca o item atual com aria-checked", () => {
    render(<Seg />);
    expect(screen.getByRole("radiogroup", { name: "Modo" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "A" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "B" })).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByRole("radio", { name: "C" }));
    expect(screen.getByRole("radio", { name: "C" })).toHaveAttribute("aria-checked", "true");
  });

  it("setas mudam o valor", () => {
    render(<Seg />);
    const a = screen.getByRole("radio", { name: "A" });
    fireEvent.keyDown(a, { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "B" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "B" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("radio", { name: "B" }), { key: "ArrowLeft" });
    fireEvent.keyDown(screen.getByRole("radio", { name: "A" }), { key: "ArrowLeft" });
    expect(screen.getByRole("radio", { name: "C" })).toHaveAttribute("aria-checked", "true");
  });
});

function Pop() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} onClick={() => setOpen(true)}>
        Abrir
      </button>
      <span>fora</span>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref}>
        <button>dentro</button>
      </Popover>
    </>
  );
}

describe("Popover", () => {
  it("Esc e clique fora fecham", async () => {
    render(<Pop />);
    fireEvent.click(screen.getByText("Abrir"));
    expect(await screen.findByText("dentro")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText("dentro"));
    expect(screen.getByText("dentro")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await vi.waitFor(() => expect(screen.queryByText("dentro")).toBeNull());
    fireEvent.click(screen.getByText("Abrir"));
    expect(await screen.findByText("dentro")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText("fora"));
    await vi.waitFor(() => expect(screen.queryByText("dentro")).toBeNull());
  });

  it("o foco volta ao âncora", async () => {
    render(<Pop />);
    fireEvent.click(screen.getByText("Abrir"));
    (await screen.findByText("dentro")).focus();
    fireEvent.keyDown(document, { key: "Escape" });
    await vi.waitFor(() => expect(screen.getByText("Abrir")).toHaveFocus());
  });
});

describe("Tooltip", () => {
  it("não aparece antes de 80ms", () => {
    vi.useFakeTimers();
    render(
      <Tooltip content="dica">
        <button>alvo</button>
      </Tooltip>,
    );
    fireEvent.mouseEnter(screen.getByText("alvo"));
    act(() => vi.advanceTimersByTime(79));
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("tooltip")).toHaveTextContent("dica");
  });

  it("aparece no foco", () => {
    vi.useFakeTimers();
    render(
      <Tooltip content="dica">
        <button>alvo</button>
      </Tooltip>,
    );
    fireEvent.focus(screen.getByText("alvo"));
    act(() => vi.advanceTimersByTime(80));
    expect(screen.getByRole("tooltip")).toHaveTextContent("dica");
    expect(screen.getByText("alvo")).toHaveAttribute("aria-describedby", screen.getByRole("tooltip").id);
  });
});
