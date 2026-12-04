import { render } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import onLight from "../../res/logo-icon-on-light.svg?raw";
import onDark from "../../res/logo-icon.svg?raw";
import redLight from "../../res/cores/vermelho/logo-icon-on-light.svg?raw";
import redDark from "../../res/cores/vermelho/logo-icon.svg?raw";
import { PrismaMark } from "./icons";
import { LogoMotion, MONO, OPEN_MS, RAINBOW, type LogoMotionKind } from "./LogoMotion";

/** As fatias de um SVG gerado por docs/logo/gerar.py (a primeira cor é a do hexágono de fundo). */
const fills = (svg: string) => [...svg.matchAll(/fill="(#\w{6})"/g)].slice(1).map((m) => m[1]);
const themed = (light: string, dark: string) => fills(light).map((c, i) => `light-dark(${c}, ${fills(dark)[i]})`);

describe("LogoMotion", () => {
  afterEach(() => {
    delete (Element.prototype as { animate?: unknown }).animate;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test("as cores são as dos SVGs gerados, nos dois temas", () => {
    expect(RAINBOW).toEqual(themed(onLight, onDark));
    expect(MONO[0]).toEqual(themed(redLight, redDark));
  });

  test.each<[LogoMotionKind, number, number]>([
    ["open", 1870, OPEN_MS],
    ["enter", 790, 1210],
    ["exit", 750, 1110],
  ])("%s troca a tela em %i ms e termina em %i ms", (kind, swapAt, doneAt) => {
    vi.useFakeTimers();
    Element.prototype.animate = (() => ({ cancel() {} })) as unknown as Element["animate"];
    const swap = vi.fn();
    const done = vi.fn();
    render(<LogoMotion kind={kind} onSwap={swap} onDone={done} />);
    vi.advanceTimersByTime(swapAt - 1);
    expect(swap).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(swap).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(doneAt - swapAt - 1);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  test("a saída parte da cor da última entrada, e só a abertura leva o nome", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    const view = render(<LogoMotion kind="enter" onDone={() => {}} />);
    expect(document.querySelector(".lm-wm")).toBeNull();
    view.unmount();
    random.mockReturnValue(0);
    const spy = vi.fn(() => ({ cancel() {} }));
    Element.prototype.animate = spy as unknown as Element["animate"];
    render(<LogoMotion kind="exit" onDone={() => {}} />).unmount();
    const frames = spy.mock.calls.flatMap((c) => (c as unknown as [Keyframe[]])[0]);
    expect(frames.some((f) => f.fill === MONO[3][0])).toBe(true);
    expect(frames.some((f) => f.fill === MONO[0][0])).toBe(false);
    render(<LogoMotion kind="open" onDone={() => {}} />);
    const wordmark = document.querySelector(".lm-wm")!.innerHTML;
    expect(wordmark).toContain('stroke="currentColor"');
    expect(wordmark).not.toContain('stroke="#');
    expect(wordmark).not.toContain("<title>");
  });

  test("PrismaMark desenha o fundo e as 6 fatias com variáveis da Gema e fallback arco-íris", () => {
    const { container } = render(<PrismaMark size={24} />);
    const svg = container.querySelector("svg.prisma-mark")!;
    expect(svg).toHaveAttribute("width", "24");
    expect(svg).toHaveAttribute("height", "24");
    const paths = [...svg.querySelectorAll("path")];
    expect(paths).toHaveLength(7);
    expect(paths[0].style.fill).toBe(`var(--gem-back, ${RAINBOW[4]})`);
    for (let i = 0; i < 6; i++) {
      expect(paths[i + 1].style.fill).toBe(`var(--gem-${i}, ${RAINBOW[i]})`);
    }
  });
});
