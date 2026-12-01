import { describe, expect, test } from "vitest";
import { cleanLabel, orderSlots, saveOf, slotLimit, steamModeOf, trimSlots, type SaveSlot } from "./saves";
import { sampleSaves } from "../test/savesSample";

const slot = (at: number, before = false): SaveSlot => ({
  name: `s${at}.zip`,
  at,
  pc: "PC",
  size: 1,
  beforeRestore: before,
  sameAsLocal: false,
  label: null,
  pinned: false,
});

describe("slots", () => {
  test("ficam os N mais novos; o 'Antes de restaurar' não conta", () => {
    const all = [slot(1), slot(5), slot(3), slot(4, true), slot(2)];
    const kept = trimSlots(all, 2);
    expect(kept.map((s) => s.at)).toEqual([5, 4, 3]);
    expect(kept.filter((s) => !s.beforeRestore)).toHaveLength(2);
  });

  test("fixo não conta nos N e a rotação nunca apaga", () => {
    const all = [slot(1), slot(2), slot(3), slot(4)];
    all[0].pinned = true;
    const kept = trimSlots(all, 2);
    expect(kept.map((s) => s.at)).toEqual([4, 3, 1]);
  });

  test("renomear e fixar no exemplo; o fixo fica depois de muitos backups", async () => {
    const p = sampleSaves({ delay: 0 });
    await p.setGame("Elden Ring", { keep: 2 });
    const oldest = (await p.slots("Elden Ring")).filter((s) => !s.pinned).at(-1)!;
    await p.setSlot("Elden Ring", oldest.name, { label: "Antes do chefe", pinned: true });
    for (let i = 0; i < 3; i++) await p.backup("Elden Ring");
    const kept = (await p.slots("Elden Ring")).find((s) => s.name === oldest.name);
    expect(kept).toMatchObject({ label: "Antes do chefe", pinned: true });
  });

  test("fixos no topo em ordem alfabética, sem nome depois; o resto do mais novo ao mais velho", () => {
    const pin = (at: number, label: string | null) => ({ ...slot(at), pinned: true, label });
    const list = [slot(1), pin(2, "zelda 10"), slot(9), pin(3, null), pin(4, "Zelda 9"), pin(5, "boss")];
    expect(orderSlots(list).map((s) => s.at)).toEqual([5, 4, 2, 3, 9, 1]);
  });

  test("o nome perde os espaços das pontas, corta no limite e vazio apaga", () => {
    expect(cleanLabel("  Chefe  ")).toBe("Chefe");
    expect(cleanLabel("   ")).toBeNull();
    expect(cleanLabel("x".repeat(80))).toHaveLength(60);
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
    const normal = (await p.slots("Elden Ring")).filter((s) => !s.beforeRestore && !s.pinned);
    expect(normal).toHaveLength(2);
    expect(normal.filter((s) => s.sameAsLocal)).toHaveLength(1);
  });

  test("restaurar guarda o save de antes num slot fora do limite", async () => {
    const p = sampleSaves({ delay: 0 });
    const [, older] = await p.slots("Elden Ring");
    const { before } = await p.restore("Elden Ring", older.name);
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

describe("modos do Steam Cloud", () => {
  test("só jogo da Steam tem modo; o do jogo vence o geral", () => {
    expect(steamModeOf({ source: "GOG", steamMode: null }, { steamMode: "together" })).toBeNull();
    expect(steamModeOf({ source: "Steam", steamMode: null }, { steamMode: "together" })).toBe("together");
    expect(steamModeOf({ source: "Steam", steamMode: "launcherOnly" }, { steamMode: "together" })).toBe("launcherOnly");
  });

  test("junto: restaurar desliga o Steam Cloud até a Steam fechar de novo", async () => {
    const p = sampleSaves({ delay: 0 });
    const elden = async () => (await p.overview()).games.find((g) => g.name === "Elden Ring")!;
    expect((await elden()).steamCloudOffAt).toBeNull();
    const [, older] = await p.slots("Elden Ring");
    // Slot mais velho que o último: a nuvem tem um arquivo que ele não tem.
    expect((await p.restore("Elden Ring", older.name)).steamBack).toEqual(["save_r0.sav"]);
    expect((await elden()).steamCloudOffAt).not.toBeNull();
  });

  test("mudar o geral só mexe nos jogos que seguem o geral", async () => {
    const p = sampleSaves({ delay: 0 });
    await p.setConfig({ steamMode: "launcherOnly" });
    let games = (await p.overview()).games;
    expect(games.find((g) => g.name === "Elden Ring")!.steamCloudOffAt).not.toBeNull();
    // Voltar a junto religa o Steam Cloud: a resposta diz o que a nuvem traz de volta, como "<jogo>: <arquivo>".
    expect(await p.setConfig({ steamMode: "together" })).toContain("Elden Ring: save_r0.sav");
    games = (await p.overview()).games;
    expect(games.find((g) => g.name === "Elden Ring")!.steamCloudOffAt).toBeNull();
    expect(games.find((g) => g.name === "Hades II")!.steamCloudOffAt).not.toBeNull();
  });
});
