import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { buttonNames, glyphKind } from "../glyphs";
import type { Action } from "./pad";
import { DUP_MS, InputProvider, usePadKind } from "./useInput";

let sony: { index: number; id: string; buttons: boolean[]; axes: number[] }[] = [];
let xinput: { index: number; id: string; buttons: boolean[]; axes: number[] }[] = [];
vi.mock("../../data/sonyPads", () => ({
  sonyPads: () => sony,
  xinputPads: () => xinput,
  watchSonyPads: () => () => {},
}));
const sonyPad = (pressed: number[]) => ({
  index: 1000,
  id: "Sony (Vendor: 054c)",
  buttons: Array.from({ length: 17 }, (_, k) => pressed.includes(k)),
  axes: [0, 0, 0, 0],
});
const xinputPad = (pressed: number[]) => ({
  index: 2000,
  id: "XInput (Vendor: 045e)",
  buttons: Array.from({ length: 17 }, (_, k) => pressed.includes(k)),
  axes: [0, 0, 0, 0],
});

type FakePad = { index: number; id: string; buttons: { pressed: boolean }[]; axes: number[] } | null;
let pads: FakePad[] = [];
const pad = (index: number, id: string, pressed: number[] = []): FakePad => ({
  index,
  id,
  buttons: Array.from({ length: 17 }, (_, k) => ({ pressed: pressed.includes(k) })),
  axes: [0, 0, 0, 0],
});

function Kind() {
  return <span data-testid="kind">{usePadKind()}</span>;
}

function mount(onAction = vi.fn(), onExitHold = vi.fn()) {
  render(
    <InputProvider onAction={onAction} onExitHold={onExitHold}>
      <Kind />
    </InputProvider>,
  );
  return { onAction, onExitHold };
}

const frames = (n: number) => act(() => vi.advanceTimersByTime(16 * n));

beforeEach(() => {
  vi.useFakeTimers();
  pads = [];
  sony = [];
  xinput = [];
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => pads });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("entrada", () => {
  test("DualSense lido pelo Rust confirma e mostra os botões do PlayStation", () => {
    const { onAction } = mount();
    sony = [sonyPad([0])];
    frames(3);
    expect(onAction.mock.calls).toEqual([["confirm"]]);
    expect(screen.getByTestId("kind").textContent).toBe("ps");
  });

  test("controle Steam Input (XInput lido pelo Rust) funciona quando a Gamepad API está vazia", () => {
    const { onAction } = mount();
    xinput = [xinputPad([0])];
    frames(3);
    expect(onAction.mock.calls).toEqual([["confirm"]]);
    expect(screen.getByTestId("kind").textContent).toBe("xbox");
  });

  test("DualSense espelhado pelo Steam Input em XInput não dispara em dobro", () => {
    const { onAction } = mount();
    sony = [sonyPad([0])];
    xinput = [xinputPad([0])];
    frames(3);
    expect(onAction.mock.calls).toEqual([["confirm"]]);
  });

  test("controle que também chega como teclado conta uma vez", () => {
    const { onAction } = mount();
    const enter = () => act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })));
    // Teclado antes do quadro do controle, e o contrário.
    enter();
    pads = [pad(0, "Xbox (Vendor: 045e)", [0])];
    frames(2);
    pads = [pad(0, "Xbox (Vendor: 045e)")];
    act(() => vi.advanceTimersByTime(DUP_MS));
    pads = [pad(0, "Xbox (Vendor: 045e)", [0])];
    frames(1);
    enter();
    expect(onAction.mock.calls).toEqual([["confirm"], ["confirm"]]);
    // Passado o intervalo, o teclado volta a valer.
    act(() => vi.advanceTimersByTime(DUP_MS));
    enter();
    expect(onAction).toHaveBeenCalledTimes(3);
  });

  test("com o DualSense já na Gamepad API, o lido pelo Rust não dispara em dobro", () => {
    const { onAction } = mount();
    pads = [pad(0, "DualSense (Vendor: 054c)", [0])];
    sony = [sonyPad([0])];
    frames(3);
    expect(onAction.mock.calls).toEqual([["confirm"]]);
  });

  test("A do Xbox dispara confirm uma vez", () => {
    const { onAction } = mount();
    pads = [pad(0, "Xbox (Vendor: 045e)", [0])];
    frames(3);
    expect(onAction.mock.calls).toEqual([["confirm"]]);
  });

  test("o tipo segue o último controle", () => {
    mount();
    pads = [pad(0, "Xbox (Vendor: 045e)"), pad(1, "DualSense (Vendor: 054c)", [0])];
    frames(2);
    expect(screen.getByTestId("kind").textContent).toBe("ps");
    pads = [pad(0, "Xbox (Vendor: 045e)", [0]), pad(1, "DualSense (Vendor: 054c)")];
    frames(2);
    expect(screen.getByTestId("kind").textContent).toBe("xbox");
  });

  test("botão já apertado quando a janela volta ao foco não dispara", () => {
    const { onAction } = mount();
    vi.mocked(document.hasFocus).mockReturnValue(false);
    pads = [pad(0, "Xbox (Vendor: 045e)", [0])];
    frames(3);
    vi.mocked(document.hasFocus).mockReturnValue(true);
    frames(3);
    expect(onAction).not.toHaveBeenCalled();
    pads = [pad(0, "Xbox (Vendor: 045e)")];
    frames(1);
    pads = [pad(0, "Xbox (Vendor: 045e)", [0])];
    frames(1);
    expect(onAction.mock.calls).toEqual([["confirm"]]);
  });

  test("controle desconectado não trava", () => {
    const { onAction } = mount();
    pads = [pad(0, "Xbox (Vendor: 045e)", [13])];
    frames(1);
    pads = [null];
    expect(() => frames(60)).not.toThrow();
    expect(onAction.mock.calls).toEqual([["down"]]);
  });

  test("teclado: x = details, Esc segurado 1 s = sair", () => {
    const { onAction, onExitHold } = mount();
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "x" })));
    expect(onAction).toHaveBeenLastCalledWith("details" satisfies Action);
    onAction.mockClear();
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    for (let i = 0; i < 20; i++) {
      act(() => {
        vi.advanceTimersByTime(55);
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", repeat: true }));
      });
    }
    act(() => void window.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape" })));
    expect(onExitHold).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
  });

  test("Esc segurado e janela sem foco: o próximo Esc ainda volta", () => {
    const { onAction } = mount();
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    act(() => void window.dispatchEvent(new Event("blur")));
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    act(() => void window.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape" })));
    expect(onAction.mock.calls).toEqual([["back"]]);
  });

  test("Esc curto é voltar", () => {
    const { onAction, onExitHold } = mount();
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    act(() => vi.advanceTimersByTime(200));
    act(() => void window.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape" })));
    expect(onAction.mock.calls).toEqual([["back"]]);
    expect(onExitHold).not.toHaveBeenCalled();
  });
});

describe("ícones dos botões", () => {
  const kind = () => screen.getByTestId("kind").textContent;
  const tree = (glyphs: string, onAction = vi.fn()) => (
    <InputProvider onAction={onAction} glyphs={glyphs}>
      <Kind />
    </InputProvider>
  );

  test("no automático seguem o último controle usado", () => {
    render(tree("auto"));
    sony = [sonyPad([0])];
    frames(3);
    expect(kind()).toBe("ps");
    sony = [];
    act(() => vi.advanceTimersByTime(DUP_MS));
    pads = [pad(0, "Xbox (Vendor: 045e)", [0])];
    frames(3);
    expect(kind()).toBe("xbox");
  });

  test("a escolha fixa o desenho sem mudar o que o controle faz", () => {
    const onAction = vi.fn();
    const view = render(tree("xbox", onAction));
    sony = [sonyPad([0])];
    frames(3);
    expect(kind()).toBe("xbox");
    expect(onAction.mock.calls).toEqual([["confirm"]]);
    view.rerender(tree("playstation", onAction));
    expect(kind()).toBe("ps");
    view.rerender(tree("auto", onAction));
    expect(kind()).toBe("ps");
  });

  test("os textos citam os botões do desenho escolhido", () => {
    expect(buttonNames(glyphKind("playstation", "xbox"), "Guia")).toEqual({ a: "✕", b: "○", lb: "L1", rb: "R1", guide: "PS" });
    expect(buttonNames(glyphKind("xbox", "ps"), "Guia")).toEqual({ a: "A", b: "B", lb: "LB", rb: "RB", guide: "Guia" });
    expect(glyphKind("auto", "nin")).toBe("nin");
  });
});
