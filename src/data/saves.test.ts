import { describe, expect, test } from "vitest";
import { saveOf, slotLimit, trimSlots, type SaveSlot } from "./saves";
import { sampleSaves } from "./savesSample";

const slot = (at: number, before = false): SaveSlot => ({
  name: `s${at}.zip`,
  at,
  pc: "PC",
  size: 1,
  beforeRestore: before,
  sameAsLocal: false,
});

describe("slots", () => {
  test("ficam os N mais novos; o 'Antes de restaurar' não conta", () => {
    const all = [slot(1), slot(5), slot(3), slot(4, true), slot(2)];
    const kept = trimSlots(all, 2);
    expect(kept.map((s) => s.at)).toEqual([5, 4, 3]);
    expect(kept.filter((s) => !s.beforeRestore)).toHaveLength(2);
  });

  test("o limite próprio do jogo vence o geral", () => {
    expect(slotLimit({ keep: null }, { keepDefault: 10 })).toBe(10);
    expect(slotLimit({ keep: 3 }, { keepDefault: 10 })).toBe(3);
  });

  test("o backup no exemplo respeita o N do jogo", async () => {
    const p = sampleSaves({ delay: 0 });
    await p.setGame("Elden Ring", { keep: 2 });
    await p.backup("Elden Ring");
    await p.backup("Elden Ring");
    await p.backup("Elden Ring");
    const normal = (await p.slots("Elden Ring")).filter((s) => !s.beforeRestore);
    expect(normal).toHaveLength(2);
    expect(normal.filter((s) => s.sameAsLocal)).toHaveLength(1);
  });

  test("restaurar guarda o save de antes num slot fora do limite", async () => {
    const p = sampleSaves({ delay: 0 });
    const [, older] = await p.slots("Elden Ring");
    const before = await p.restore("Elden Ring", older.name);
    expect(before.beforeRestore).toBe(true);
    const after = await p.slots("Elden Ring");
    expect(after.find((s) => s.sameAsLocal)?.name).toBe(older.name);
  });
});

test("saveOf acha o jogo pelo nome quando a ponte não manda o id", async () => {
  const o = await sampleSaves({ delay: 0 }).overview();
  expect(saveOf(o, { id: 7, name: "elden ring" })?.name).toBe("Elden Ring");
  expect(saveOf(o, { id: 7, name: "Outro" })).toBeUndefined();
});
