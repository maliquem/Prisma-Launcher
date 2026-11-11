import { describe, expect, it } from "vitest";
import { contrast, ensureContrast, fromOklch, isGamePalette, shiftNeutral, textOn, toOklch } from "./color";

const DARK_BG = "#0a0c0d";
const LIGHT_BG = "#eceff0";

const hueDiff = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};

describe("conversão OKLCH", () => {
  it("branco, preto e ida e volta", () => {
    expect(toOklch("#ffffff").l).toBeCloseTo(1, 3);
    expect(toOklch("#000000").l).toBeCloseTo(0, 3);
    expect(toOklch("#808080").c).toBeLessThan(0.001);
    for (const hex of ["#ff5a1f", "#2fb8a6", "#f2c14e", "#123456", "#fafafa"]) {
      const { l, c, h } = toOklch(hex);
      expect(fromOklch(l, c, h)).toBe(hex);
    }
  });
  it("croma alto demais é reduzido, mantendo matiz", () => {
    const { h } = toOklch("#ff0000");
    const out = fromOklch(0.9, 0.4, h);
    expect(toOklch(out).c).toBeLessThan(0.4);
    expect(hueDiff(toOklch(out).h, h)).toBeLessThan(5);
  });
});

describe("contrast", () => {
  it("preto sobre branco é 21", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#777777")).toBeCloseTo(1, 5);
  });
});

describe("ensureContrast", () => {
  it("quase branco no fundo claro sobe para pelo menos 3", () => {
    const out = ensureContrast("#fafafa", LIGHT_BG);
    expect(contrast(out, LIGHT_BG)).toBeGreaterThanOrEqual(3);
  });
  it("quase preto no fundo escuro sobe para pelo menos 3", () => {
    const out = ensureContrast("#050505", DARK_BG);
    expect(contrast(out, DARK_BG)).toBeGreaterThanOrEqual(3);
  });
  it("cinza puro funciona nos dois", () => {
    for (const bg of [DARK_BG, LIGHT_BG]) {
      const out = ensureContrast("#808080", bg);
      expect(contrast(out, bg)).toBeGreaterThanOrEqual(3);
    }
  });
  it("cor que já passa não muda", () => {
    expect(ensureContrast("#ff5a1f", DARK_BG)).toBe("#ff5a1f");
    expect(ensureContrast("#2a6fd6", LIGHT_BG)).toBe("#2a6fd6");
  });
  it("mantém o matiz (menos de 1 grau) em cores com croma acima de 0,02", () => {
    for (const hex of ["#ff5a1f", "#2fb8a6", "#f2c14e", "#7c5cff", "#3fa34d", "#e8d4ff"]) {
      for (const bg of [DARK_BG, LIGHT_BG]) {
        const before = toOklch(hex);
        expect(before.c).toBeGreaterThan(0.02);
        const out = ensureContrast(hex, bg);
        expect(contrast(out, bg)).toBeGreaterThanOrEqual(3);
        expect(hueDiff(toOklch(out).h, before.h)).toBeLessThan(1);
      }
    }
  });
});

describe("textOn", () => {
  it("devolve o que tem mais contraste", () => {
    for (const hex of ["#ff5a1f", "#2fb8a6", "#123456", "#ffffff"]) {
      const t = textOn(hex);
      const other = t === "#000000" ? "#ffffff" : "#000000";
      expect(contrast(hex, t)).toBeGreaterThanOrEqual(contrast(hex, other));
    }
    expect(textOn("#f2c14e")).toBe("#000000");
    expect(textOn("#0a0c0d")).toBe("#ffffff");
  });
});

describe("shiftNeutral", () => {
  it("muda só o matiz; neutro não mexe", () => {
    const base = "#171e22";
    expect(shiftNeutral(base, "neutral")).toBe(base);
    const warm = shiftNeutral(base, "warm");
    const cool = shiftNeutral(base, "cool");
    expect(toOklch(warm).l).toBeCloseTo(toOklch(base).l, 1);
    expect(toOklch(cool).l).toBeCloseTo(toOklch(base).l, 1);
    expect(warm).not.toBe(cool);
  });
});

describe("isGamePalette", () => {
  it("aceita de 1 a 3 cores em hex", () => {
    expect(isGamePalette(["#d4a640"])).toBe(true);
    expect(isGamePalette(["#d4a640", "#3d8bff"])).toBe(true);
    expect(isGamePalette(["#d4a640", "#3d8bff", "#e0527a"])).toBe(true);
  });

  it("recusa vazia, nula, com mais de 3 ou com hex ruim", () => {
    expect(isGamePalette([])).toBe(false);
    expect(isGamePalette(null)).toBe(false);
    expect(isGamePalette(undefined)).toBe(false);
    expect(isGamePalette(["#111111", "#222222", "#333333", "#444444"])).toBe(false);
    expect(isGamePalette(["dourado"])).toBe(false);
  });
});
