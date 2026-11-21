import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PAD_ECHO_MS, useOverlayInput } from "./useOverlayInput";

vi.mock("../data/sonyPads", () => ({ sonyPads: () => [], watchSonyPads: () => () => {} }));

let pads: { index: number; id: string; buttons: { pressed: boolean }[]; axes: number[] }[] = [];
const xbox = (pressed: number[] = [], axes = [0, 0, 0, 0]) => [
  { index: 0, id: "Xbox (Vendor: 045e)", buttons: Array.from({ length: 17 }, (_, k) => ({ pressed: pressed.includes(k) })), axes },
];

function Mode() {
  return <span data-testid="mode">{useOverlayInput(true, () => {}).mode}</span>;
}
const mode = () => screen.getByTestId("mode").textContent;
const frames = (n: number) => act(() => vi.advanceTimersByTime(16 * n));
const fire = (e: Event) => act(() => void window.dispatchEvent(e));
const move = () => {
  const e = new MouseEvent("mousemove");
  Object.defineProperty(e, "movementX", { value: 4 });
  return e;
};

beforeEach(() => {
  vi.useFakeTimers();
  pads = [];
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => pads });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("o cursor e o clique que o analógico e o A mandam não trocam os ícones para o teclado", () => {
  render(<Mode />);
  frames(2);
  // Analógico: é usar o controle, e o cursor que ele move vem como mouse.
  pads = xbox([], [0.8, 0, 0, 0]);
  frames(1);
  expect(mode()).toBe("pad");
  fire(move());
  pads = xbox([0]);
  frames(1);
  fire(new MouseEvent("mousedown"));
  pads = xbox();
  frames(1);
  fire(new MouseEvent("mousedown"));
  fire(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(mode()).toBe("pad");
  // Folga do analógico parado não conta como uso.
  act(() => vi.advanceTimersByTime(PAD_ECHO_MS));
  pads = xbox([], [0.1, -0.1, 0, 0]);
  frames(1);
  fire(move());
  expect(mode()).toBe("mouse");
  pads = xbox([1]);
  frames(1);
  expect(mode()).toBe("pad");
  pads = xbox();
  act(() => vi.advanceTimersByTime(PAD_ECHO_MS));
  fire(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(mode()).toBe("mouse");
});
