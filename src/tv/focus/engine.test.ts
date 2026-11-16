import { describe, expect, test } from "vitest";
import { nearest, pickNext, type Box } from "./engine";

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
const from = box(0, 0, 100, 100);

describe("pickNext", () => {
  test("direita só no feixe", () => {
    expect(pickNext(from, [box(200, 0, 300, 100), box(150, 300, 250, 400)], "right")).toBe(0);
  });
  test("direita sem feixe dá null", () => {
    expect(pickNext(from, [box(150, 300, 250, 400)], "right")).toBeNull();
  });
  test("baixo prefere sobreposição", () => {
    expect(pickNext(from, [box(500, 120, 600, 220), box(0, 600, 100, 700)], "down")).toBe(1);
  });
  test("baixo sem sobreposição cai no mais próximo", () => {
    expect(pickNext(from, [box(500, 120, 600, 220)], "down")).toBe(0);
  });
  test("ignora quem está a 4 px", () => {
    expect(pickNext(from, [box(3, 0, 103, 100)], "right")).toBeNull();
  });
  test("nearest pelo centro", () => {
    expect(nearest(from, [box(900, 900, 1000, 1000), box(120, 0, 220, 100)])).toBe(1);
    expect(nearest(from, [])).toBeNull();
  });
});
