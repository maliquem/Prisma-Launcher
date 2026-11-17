import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("./api", () => ({
  getSetting: (k: string) => Promise.resolve(store.get(k) ?? null),
  setSetting: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
}));

import { OVERLAY_GAMES_KEY, parseIds, setOverlayGame } from "./overlay";

describe("jogos com overlay", () => {
  beforeEach(() => store.clear());
  it("lista corrompida vira vazia", () => {
    expect(parseIds(null)).toEqual([]);
    expect(parseIds("{")).toEqual([]);
    expect(parseIds('[1,"x",2.5,3]')).toEqual([1, 3]);
  });
  it("liga e desliga sem repetir", async () => {
    await setOverlayGame(7, true);
    await setOverlayGame(7, true);
    await setOverlayGame(9, true);
    expect(await setOverlayGame(7, false)).toEqual([9]);
    expect(store.get(OVERLAY_GAMES_KEY)).toBe("[9]");
  });
});
