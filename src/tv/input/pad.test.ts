import { describe, expect, test } from "vitest";
import { padActions, padKind, Repeater } from "./pad";

const b = (i: number) => Array.from({ length: 17 }, (_, k) => k === i);

describe("pad", () => {
  test("padKind lê o fabricante", () => {
    expect(padKind("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)")).toBe("xbox");
    expect(padKind("DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)")).toBe("ps");
    expect(padKind("Pro Controller (Vendor: 057e Product: 2009)")).toBe("nin");
    expect(padKind("054c-0ce6-Wireless Controller")).toBe("ps");
    expect(padKind("Generic USB Joystick")).toBe("xbox");
  });

  test("Nintendo troca confirmar e voltar", () => {
    expect(padActions("xbox", b(0), [0, 0])).toEqual(new Set(["confirm"]));
    expect(padActions("nin", b(1), [0, 0])).toEqual(new Set(["confirm"]));
    expect(padActions("nin", b(0), [0, 0])).toEqual(new Set(["back"]));
    expect(padActions("xbox", b(3), [0, 0])).toEqual(new Set(["filters"]));
    expect(padActions("xbox", b(2), [0, 0])).toEqual(new Set(["details"]));
    expect(padActions("ps", b(9), [0, 0])).toEqual(new Set(["menu"]));
    expect(padActions("ps", b(8), [0, 0])).toEqual(new Set(["view"]));
    expect(padActions("xbox", b(6), [0, 0])).toEqual(new Set(["prevGame"]));
    expect(padActions("xbox", b(7), [0, 0])).toEqual(new Set(["nextGame"]));
    expect(padActions("xbox", b(4), [0, 0])).toEqual(new Set(["prev"]));
    expect(padActions("xbox", b(15), [0, 0])).toEqual(new Set(["right"]));
    expect(padActions("xbox", b(-1), [0, 0.8])).toEqual(new Set(["down"]));
    expect(padActions("xbox", b(-1), [0.3, 0])).toEqual(new Set());
  });

  test("Repeater: borda, atraso e repetição", () => {
    const r = new Repeater();
    expect(r.step(new Set(["down"]), 0)).toEqual(["down"]);
    expect(r.step(new Set(["down"]), 300)).toEqual([]);
    expect(r.step(new Set(["down"]), 350)).toEqual(["down"]);
    expect(r.step(new Set(["down"]), 440)).toEqual(["down"]);
  });

  test("Repeater: confirmar segurado não repete", () => {
    const r = new Repeater();
    expect(r.step(new Set(["confirm"]), 0)).toEqual(["confirm"]);
    expect(r.step(new Set(["confirm"]), 2000)).toEqual([]);
    expect(r.step(new Set(), 2010)).toEqual([]);
    expect(r.step(new Set(["confirm"]), 2020)).toEqual(["confirm"]);
  });
});
