import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("./api", () => ({
  savesOverview: vi.fn(async () => ({ bridge: "ready" })),
  savesSlots: vi.fn(async () => []),
  savesBackup: vi.fn(async () => null),
  savesRestore: vi.fn(async () => ({ before: { name: "x.zip" }, steamBack: [] })),
  savesSetSlot: vi.fn(async () => {}),
  savesSync: vi.fn(async () => ({ kind: "upToDate" })),
  savesDownload: vi.fn(async () => "C:\\Downloads\\a.zip"),
  savesSetConfig: vi.fn(async () => []),
  savesEnable: vi.fn(async () => {}),
  savesSetGame: vi.fn(async () => ["a.sav"]),
  savesSetEmulator: vi.fn(async () => {}),
  savesBackupEmulator: vi.fn(async () => {}),
  savesSyncEmulator: vi.fn(async () => {}),
  savesOpenPrisma: vi.fn(async () => {}),
  savesOpenFolder: vi.fn(async () => {}),
}));

import * as api from "./api";
import { SaveError } from "./saves";
import { savesBridge, toSaveError } from "./savesBridge";

beforeEach(() => vi.clearAllMocks());

describe("savesBridge", () => {
  test("encaminha pedidos diretamente para os comandos do núcleo", async () => {
    const p = savesBridge();
    await p.overview();
    expect(api.savesOverview).toHaveBeenCalledTimes(1);
    await p.slots("Elden Ring");
    expect(api.savesSlots).toHaveBeenCalledWith("Elden Ring");
    await p.backup("Elden Ring");
    expect(api.savesBackup).toHaveBeenCalledWith("Elden Ring");
    await p.setSlot("Elden Ring", "s.zip", { label: null, pinned: true });
    expect(api.savesSetSlot).toHaveBeenCalledWith("Elden Ring", "s.zip", { label: null, pinned: true });
    expect(await p.download("Elden Ring", "a.zip", "C:\\Downloads")).toBe("C:\\Downloads\\a.zip");
    expect(await p.setGame("Elden Ring", { steamMode: "together" })).toEqual(["a.sav"]);
    await p.setEmulator("duckstation", { saves: true, states: true, dir: "C:\\Saves" });
    expect(api.savesSetEmulator).toHaveBeenCalledWith("duckstation", { saves: true, states: true, dir: "C:\\Saves" });
    await p.openPrisma();
    expect(api.savesOpenPrisma).toHaveBeenCalledTimes(1);
    await p.openFolder("Elden Ring");
    expect(api.savesOpenFolder).toHaveBeenCalledWith("Elden Ring");
  });

  test("converte erro save_failed do núcleo em SaveError tipado", async () => {
    vi.mocked(api.savesBackup).mockRejectedValueOnce({ code: "save_failed", params: { saveCode: "steam_open", reason: "Steam aberta" } });
    await expect(savesBridge().backup("Elden Ring")).rejects.toMatchObject({
      name: "Error",
      code: "steam_open",
      message: "Steam aberta",
    });
    expect(toSaveError({ code: "save_failed", params: { saveCode: "no_login", reason: "sem conta" } })).toBeInstanceOf(SaveError);
    const other = { code: "prisma_unavailable", params: {} };
    expect(toSaveError(other)).toBe(other);
  });
});
