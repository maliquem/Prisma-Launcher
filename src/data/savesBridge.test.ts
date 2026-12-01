import { beforeEach, describe, expect, test, vi } from "vitest";

// Sem rede e sem os dados dela: o `prisma_save` é um roteiro em memória, e as configurações um Map.
const h = vi.hoisted(() => ({
  settings: new Map<string, string>(),
  status: { installed: true, connected: true, appVersion: "1", caps: ["saves", "saves.download"], protocolMismatch: false },
  savesDir: "C:\\Emu\\memcards" as string | null,
  statesDir: "C:\\Emu\\savestates" as string | null,
  library: [{ id: 3, name: "Elden Ring", source: "steam", installed: true }] as Array<{ id: number; name: string; source: string; installed: boolean; hidden?: boolean }>,
  pcgw: new Map<number, string | null>([[3, "%APPDATA%\\EldenRing"]]),
  reply: (_req: Record<string, unknown>): Record<string, unknown> => ({ type: "failed", code: "failed", reason: "sem roteiro" }),
}));
vi.mock("./api", () => ({
  getSetting: vi.fn(async (k: string) => h.settings.get(k) ?? null),
  setSetting: vi.fn(async (k: string, v: string) => void h.settings.set(k, v)),
  prismaStatus: vi.fn(async () => h.status),
  prismaReconnect: vi.fn(async () => h.status),
  prismaSave: vi.fn(async (req: Record<string, unknown>) => h.reply(req)),
  listEmulators: vi.fn(async () => [{ id: 1, name: "DuckStation", preset: "duckstation", exe: "C:\\Emu\\duck.exe", profiles: [] }]),
  emulatorSaveDirs: vi.fn(async () => ({ saves: h.savesDir, states: h.statesDir, version: "0.1-7465", files: [] })),
  steamRunning: vi.fn(async () => false),
  listGames: vi.fn(async () => h.library),
  getGamePcgw: vi.fn(async (id: number) => {
    const path = h.pcgw.get(id);
    return path ? { data: { saves: [{ system: "Windows", path }] } } : null;
  }),
  getGame: vi.fn(async (id: number) => ({ id, source: "steam", sourceId: "1245620", installDir: "D:\\Elden" })),
  openSaveFolder: vi.fn(async () => {}),
  prismaOpenPage: vi.fn(async () => {}),
  prismaShowBackup: vi.fn(async () => {}),
}));

import * as api from "./api";
import { savesBridge } from "./savesBridge";

const GENERAL = { type: "save_config", pc: "DESKTOP", keep_default: 10, on: true, keep: 0, steam_mode_default: "together", steam_mode: null, steam_cloud_off: false, job: 0, steam_back: [] };
const sent = () => vi.mocked(api.prismaSave).mock.calls.map(([r]) => r as Record<string, unknown>);
const ELDEN = { name: "Elden Ring", gameId: 3, source: "Steam", savePath: "%APPDATA%\\EldenRing" };

beforeEach(() => {
  vi.clearAllMocks();
  h.settings.clear();
  h.savesDir = "C:\\Emu\\memcards";
  h.statesDir = "C:\\Emu\\savestates";
  h.library = [{ id: 3, name: "Elden Ring", source: "steam", installed: true }];
  h.pcgw = new Map([[3, "%APPDATA%\\EldenRing"]]);
  h.status = { installed: true, connected: true, appVersion: "1", caps: ["saves", "saves.download"], protocolMismatch: false };
  // Com login, ligar um jogo devolve o trabalho do Enable (`job` diferente de 0).
  h.reply = (req) =>
    req.type === "save_config" ? { ...GENERAL, job: req.on ? 9 : 0 } : { type: "save_job", job: 1, state: "done", files: 0, states: 0 };
});

describe("resumo", () => {
  test("sem Prisma instalado: desconectado, sem dados de exemplo", async () => {
    h.status = { ...h.status, installed: false, connected: false };
    const o = await savesBridge().overview();
    expect(o.bridge).toBe("noPrisma");
    expect(o.games).toEqual([]);
    expect(api.prismaSave).not.toHaveBeenCalled();
  });

  test("Prisma fechado e nada ligado: não abre o Prisma só para a tela vazia", async () => {
    h.status = { ...h.status, connected: false };
    const o = await savesBridge().overview();
    expect(o).toMatchObject({ bridge: "ready", prismaOpen: false, games: [] });
    expect(api.prismaSave).not.toHaveBeenCalled();
  });

  test("o Prisma não abre: a lista daqui com o aviso de fechado; Prisma antigo pede a versão nova", async () => {
    const p = savesBridge();
    await p.enable(ELDEN);
    h.status = { ...h.status, connected: false };
    h.reply = () => {
      throw { code: "prisma_unavailable", params: {} };
    };
    const o = await p.overview();
    expect(o).toMatchObject({ bridge: "ready", prismaOpen: false, games: [{ name: "Elden Ring", state: "ok" }] });
    h.status = { ...h.status, connected: true, caps: ["meter"] };
    expect((await p.overview()).bridge).toBe("noPrisma");
  });

  test("Prisma sem o cap saves: o resumo pede atualizar, com a versão e se o protocolo é outro", async () => {
    h.status = { installed: true, connected: true, appVersion: "0.9", caps: ["meter"], protocolMismatch: false };
    expect((await savesBridge().overview()).oldPrisma).toEqual({ version: "0.9", mismatch: false });
    h.status = { installed: true, connected: true, appVersion: "2.0", caps: [], protocolMismatch: true } as typeof h.status;
    expect((await savesBridge().overview()).oldPrisma).toEqual({ version: "2.0", mismatch: true });
    h.status = { installed: true, connected: false, appVersion: "2.0", caps: [], protocolMismatch: false };
    expect((await savesBridge().overview()).oldPrisma).toBeNull();
  });

  test("Backup desligado no Prisma (sem cap saves em >= 2.4.0 ou código disabled): retorna disabled e abre o Prisma", async () => {
    const p = savesBridge();
    h.status = { installed: true, connected: true, appVersion: "2.4.0", caps: ["options"], protocolMismatch: false };
    expect(await p.overview()).toMatchObject({ bridge: "disabled", oldPrisma: null });
    await p.openPrisma();
    expect(api.prismaShowBackup).toHaveBeenCalledTimes(1);

    // Backup ligado no Hello antigo, mas desligado depois nas configurações do Prisma: SaveConfig responde disabled.
    h.status = { installed: true, connected: true, appVersion: "2.4.0", caps: ["saves", "page.backup"], protocolMismatch: false };
    h.reply = () => ({ type: "failed", code: "disabled", reason: "Backup desligado" });
    expect(await p.overview()).toMatchObject({ bridge: "disabled", oldPrisma: null });
    await p.openPrisma();
    expect(api.prismaShowBackup).toHaveBeenCalledTimes(2);
    expect(api.prismaOpenPage).not.toHaveBeenCalled();

    // Prisma fechado + jogo salvo antes: abriu em background sem `saves` → detecta disabled após reconexão.
    await p.enable({ ...ELDEN, savePath: null });
    h.status = { installed: true, connected: false, appVersion: null as unknown as string, caps: [], protocolMismatch: false };
    vi.mocked(api.prismaStatus)
      .mockResolvedValueOnce(h.status)
      .mockResolvedValueOnce({ installed: true, connected: true, appVersion: "2.4.0", caps: ["options"], protocolMismatch: false });
    h.reply = () => {
      throw { code: "prisma_unavailable", params: {} };
    };
    expect(await p.overview()).toMatchObject({ bridge: "disabled", prismaOpen: true });

    // Backup desligado no Hello anterior, mas já religado no Prisma: reconexão vê `saves` e entra em ready.
    h.status = { installed: true, connected: true, appVersion: "2.4.0", caps: ["options"], protocolMismatch: false };
    h.reply = (req) => (req.type === "save_config" ? GENERAL : { type: "save_slots", slots: [] });
    vi.mocked(api.prismaReconnect).mockResolvedValueOnce({
      installed: true,
      connected: true,
      appVersion: "2.4.0",
      caps: ["saves", "page.backup"],
      protocolMismatch: false,
    });
    expect(await p.overview()).toMatchObject({ bridge: "ready" });

    // Sem login (Backup ligado): openPrisma abre direto a página Backup via ponte.
    h.status = { installed: true, connected: true, appVersion: "2.4.0", caps: ["saves", "page.backup"], protocolMismatch: false };
    h.reply = () => ({ type: "failed", code: "no_login", reason: "sem login" });
    expect(await p.overview()).toMatchObject({ bridge: "noLogin" });
    await p.openPrisma();
    expect(api.prismaOpenPage).toHaveBeenCalledWith("backup");
  });

  test("sem conta do Google: ligar falha com no_login, o resumo mostra noLogin até o login voltar", async () => {
    // Como o Prisma: o `SaveConfig` passa sem login e descarta o Enable (`job: 0`); os outros pedidos falham.
    h.reply = (req) => (req.type === "save_config" ? GENERAL : { type: "failed", code: "no_login", reason: "sem login" });
    const p = savesBridge();
    await expect(p.enable(ELDEN)).rejects.toMatchObject({ code: "no_login" });
    expect((await p.overview()).bridge).toBe("noLogin");
    h.reply = (req) => (req.type === "save_config" ? GENERAL : { type: "save_slots", slots: [] });
    expect((await p.overview()).bridge).toBe("ready");
    expect(sent().filter((r) => r.type === "save_slots")).toHaveLength(2);
    await p.overview();
    expect(sent().filter((r) => r.type === "save_slots")).toHaveLength(2);
  });

  test("jogo ligado: lista com a configuração do Prisma, e o Steam Cloud desligado ganha a hora", async () => {
    const p = savesBridge();
    await p.enable(ELDEN);
    expect(sent()[0]).toMatchObject({
      type: "save_config",
      on: true,
      target: { kind: "game", name: "Elden Ring", paths: ["%APPDATA%\\EldenRing"], install_dir: "D:\\Elden", steam_appid: 1245620 },
    });
    h.reply = (req) => (req.target ? { ...GENERAL, keep: 20, steam_mode: "launcher_only", steam_cloud_off: true } : GENERAL);
    const o = await p.overview();
    expect(o.bridge).toBe("ready");
    expect(o.config).toMatchObject({ pc: "DESKTOP", keepDefault: 10, steamMode: "together" });
    expect(o.games[0]).toMatchObject({ name: "Elden Ring", gameId: 3, keep: 20, steamMode: "launcherOnly", state: "ok", fromPcgw: true });
    expect(o.games[0].steamCloudOffAt).toEqual(expect.any(Number));
    expect(o.emulators[0]).toMatchObject({ id: "duckstation", name: "DuckStation", version: "0.1-7465", saves: null, dir: "C:\\Emu\\memcards" });
    expect(o.canDownload).toBe(true);
    expect(o.prismaVersion).toBe("1");
  });

  test("jogo sem pasta: fica só no Launcher (nopath), sem pedido ao Prisma", async () => {
    const p = savesBridge();
    await p.enable({ ...ELDEN, savePath: null });
    expect(api.prismaSave).not.toHaveBeenCalled();
    expect((await p.overview()).games[0].state).toBe("nopath");
  });
});

describe("pedidos", () => {
  test("falha no fim do trabalho vira SaveError pelo código, e o Drive fora do ar fica anotado", async () => {
    const p = savesBridge();
    await p.enable(ELDEN);
    h.reply = (req) => (req.type === "save_backup" ? { type: "save_job", job: 2, state: "failed", code: "drive", reason: "offline" } : GENERAL);
    await expect(p.backup("Elden Ring")).rejects.toMatchObject({ code: "drive" });
    expect((await p.overview()).driveErrorAt).toEqual(expect.any(Number));
    h.reply = () => ({ type: "failed", code: "not_supported", reason: "sem Steam" });
    await expect(p.backup("Elden Ring")).rejects.toMatchObject({ code: "not_supported" });
    h.reply = () => ({ type: "failed", code: "novo", reason: "?" });
    await expect(p.backup("Elden Ring")).rejects.toMatchObject({ code: "failed" });
  });

  test("backup e slots atualizam o resumo do jogo", async () => {
    const p = savesBridge();
    await p.enable(ELDEN);
    const slot = { name: "2026-11-29_1200_DESKTOP.zip", taken_at: 1764417600, pc: "DESKTOP", size: 2048, label: "", pinned: false };
    h.reply = (req) => (req.type === "save_backup" ? { type: "save_job", job: 2, state: "done", slot, files: 3, states: 0 } : GENERAL);
    expect(await p.backup("Elden Ring")).toMatchObject({ name: slot.name, at: slot.taken_at, label: null });
    const g = (await p.overview()).games[0];
    expect(g).toMatchObject({ last: { at: slot.taken_at, pc: "DESKTOP" }, slotCount: 1, driveBytes: 2048 });
  });

  test("sync: pergunta, baixou ou em dia", async () => {
    const p = savesBridge();
    await p.enable(ELDEN);
    const slot = { name: "b.zip", taken_at: 20, pc: "NOTEBOOK", size: 1 };
    h.reply = () => ({ type: "save_job", job: 3, state: "ask", local_changed: 10, slot });
    expect(await p.sync("Elden Ring")).toMatchObject({ kind: "ask", localChangedAt: 10, slot: { pc: "NOTEBOOK" } });
    h.reply = () => ({ type: "save_job", job: 3, state: "done", slot, files: 1, states: 0 });
    expect(await p.sync("Elden Ring")).toMatchObject({ kind: "downloaded", slot: { name: "b.zip" } });
    h.reply = () => ({ type: "save_job", job: 3, state: "done", files: 0, states: 0 });
    expect(await p.sync("Elden Ring")).toEqual({ kind: "upToDate" });
  });

  test("restaurar devolve os jogos que voltam ao Steam Cloud; sem o antes, o desfazer volta ao slot igual ao save daqui", async () => {
    const p = savesBridge();
    await p.enable(ELDEN);
    const same = { name: "b.zip", taken_at: 5, pc: "DESKTOP", size: 1, same_as_local: true };
    h.reply = (req) =>
      req.type === "save_slots"
        ? { type: "save_slots", slots: [{ ...same, name: "c.zip", same_as_local: false }, same] }
        : { type: "save_job", job: 4, state: "done", files: 1, states: 0, steam_back: ["Elden Ring"] };
    const r = await p.restore("Elden Ring", "a.zip");
    expect(r.steamBack).toEqual(["Elden Ring"]);
    expect(r.before.name).toBe("b.zip");
    expect(sent().at(-1)).toMatchObject({ type: "save_restore", slot: "a.zip", game: { name: "Elden Ring", steam_appid: 1245620 } });
  });

  test("desligar: steam_back, a Steam aberta não é falha, e o jogo sai da lista", async () => {
    const p = savesBridge();
    await p.enable(ELDEN);
    h.reply = (req) =>
      req.type === "save_status"
        ? { type: "save_job", job: 5, state: "failed", code: "steam_open", reason: "Steam aberta" }
        : { ...GENERAL, job: 5, steam_back: ["Elden Ring"] };
    expect(await p.setGame("Elden Ring", { on: false })).toEqual(["Elden Ring"]);
    expect(sent().at(-1)).toEqual({ type: "save_status", job: 5 });
    h.reply = () => GENERAL;
    expect((await p.overview()).games).toEqual([]);
  });

  test("slots por jogo, nome do slot e geral", async () => {
    const p = savesBridge();
    await p.enable(ELDEN);
    await p.setGame("Elden Ring", { keep: null });
    expect(sent().at(-1)).toMatchObject({ keep: 0, target: { name: "Elden Ring" } });
    await p.setSlot("Elden Ring", "a.zip", { label: null });
    expect(sent().at(-1)).toEqual({ type: "save_slot_edit", game: "Elden Ring", slot: "a.zip", label: "", pinned: undefined });
    await p.setConfig({ keepDefault: 15, syncBeforeLaunch: false });
    expect(sent().at(-1)).toEqual({ type: "save_config", keep: 15 });
    h.reply = () => ({ ...GENERAL, pc: "NOTEBOOK" });
    await p.setConfig({ pc: "NOTEBOOK" });
    expect(sent().at(-1)).toEqual({ type: "save_config", pc: "NOTEBOOK" });
    expect((await p.overview()).config).toMatchObject({ pc: "NOTEBOOK", syncBeforeLaunch: false });
  });

  test("baixar o .zip devolve o caminho", async () => {
    h.reply = () => ({ type: "save_job", job: 6, state: "done", files: 1, states: 0, path: "C:\\Downloads\\a.zip" });
    expect(await savesBridge().download("Elden Ring", "a.zip", "C:\\Downloads")).toBe("C:\\Downloads\\a.zip");
    expect(sent()[0]).toEqual({ type: "save_download", game: "Elden Ring", slot: "a.zip", dest: "C:\\Downloads" });
  });

  test("emulador: ligar manda as pastas e a versão; sync e backup guardam de onde veio o state", async () => {
    const p = savesBridge();
    await p.setEmulator("duckstation", { saves: true, states: true });
    expect(sent()[0]).toMatchObject({
      type: "save_config",
      on: true,
      target: { kind: "emulator", name: "DuckStation", saves: "C:\\Emu\\memcards", states: "C:\\Emu\\savestates", version: "0.1-7465" },
    });
    h.reply = () => ({ type: "save_job", job: 7, state: "done", files: 1, states: 1, state_from: { pc: "NOTEBOOK", version: "0.1-7390" } });
    await p.syncEmulator("duckstation");
    expect(sent().at(-1)).toMatchObject({ type: "save_sync", target: { kind: "emulator" } });
    h.reply = () => GENERAL;
    expect((await p.overview()).emulators[0]).toMatchObject({ saves: true, states: true, stateFrom: { pc: "NOTEBOOK", version: "0.1-7390" } });
  });

  test("emulador sem pasta de save state: os states não ligam e nunca vai pasta vazia", async () => {
    h.statesDir = null;
    const p = savesBridge();
    await p.setEmulator("duckstation", { saves: true, states: true });
    expect(sent()[0]).toMatchObject({ type: "save_config", on: true, target: { kind: "emulator", states: "" } });
    h.reply = () => GENERAL;
    expect((await p.overview()).emulators[0]).toMatchObject({ saves: true, states: false, hasStates: false });
  });

  test("emulador sem pasta de saves (melonDS ao lado da ROM): nada liga e nada vai ao Prisma", async () => {
    h.savesDir = null;
    h.statesDir = null;
    const p = savesBridge();
    await p.setEmulator("duckstation", { saves: true, states: true });
    expect(sent().filter((r) => r.type === "save_config" && r.target)).toEqual([]);
    h.reply = () => GENERAL;
    expect((await p.overview()).emulators[0]).toMatchObject({ saves: false, states: false });
  });
});

describe("descoberta multi-PC (saves.games)", () => {
  test("sem a cap saves.games não envia save_games; com ela casa biblioteca, PCGW, emulador e respeita exclusão", async () => {
    const p = savesBridge();
    await p.overview();
    expect(sent().some((r) => r.type === "save_games")).toBe(false);

    h.status = { installed: true, connected: true, appVersion: "2.5.0", caps: ["saves", "saves.download", "saves.games"], protocolMismatch: false };
    h.library = [
      { id: 3, name: "Elden Ring", source: "steam", installed: true },
      { id: 8, name: "Noita", source: "gog", installed: true },
      { id: 9, name: "Hades II", source: "steam", installed: false },
      { id: 10, name: "Celeste", source: "steam", installed: true, hidden: true },
    ];
    h.pcgw = new Map([[3, "%APPDATA%\\EldenRing"], [8, null]]);
    const slot = { name: "a.zip", taken_at: 100, pc: "OUTRO", size: 512, pinned: false, before_restore: false };
    h.reply = (req) => {
      if (req.type === "save_games") return { type: "save_games", games: ["Elden Ring", "Noita", "Hades II", "Celeste", "Silent Hill 2"], emulators: ["DuckStation"] };
      if (req.type === "save_slots") return { type: "save_slots", slots: [slot] };
      if (req.type === "save_sync") return { type: "save_job", job: 5, state: "done", slot };
      if (req.type === "save_config") return { ...GENERAL, job: req.on ? 9 : 0 };
      return GENERAL;
    };

    const o = await p.overview();
    expect(sent().some((r) => r.type === "save_games")).toBe(true);
    // Só jogos instalados e visíveis casam; não instalados ou ocultos ficam em driveGames.
    expect(o.games.map((g) => [g.name, g.state, g.slotCount])).toEqual([
      ["Elden Ring", "ok", 1],
      ["Noita", "nopath", 1],
    ]);
    expect(o.driveGames).toEqual(["Hades II", "Celeste", "Silent Hill 2"]);
    expect(o.emulators[0]).toMatchObject({ id: "duckstation", saves: true, states: false });
    // Nunca dispara Enable silencioso durante a descoberta.
    expect(sent().some((r) => r.type === "save_config" && r.on === true && (r.target as Record<string, unknown>).kind === "game")).toBe(false);

    // Após sync resolvido, o bridge ativa `on: true` no Prisma para alinhar o Steam Cloud neste PC.
    await p.sync("Elden Ring");
    expect(
      sent().some((r) => r.type === "save_config" && r.on === true && (r.target as Record<string, unknown>).name === "Elden Ring"),
    ).toBe(true);

    // Desligar Noita marca como dispensado e ele não volta no próximo overview.
    await p.setGame("Noita", { on: false });
    const afterOff = await p.overview();
    expect(afterOff.games.map((g) => g.name)).toEqual(["Elden Ring"]);
  });

  test("descoberta não sobrescreve emulador já desligado à mão nem grava se save_config falhar", async () => {
    h.status = { installed: true, connected: true, appVersion: "2.5.0", caps: ["saves", "saves.games"], protocolMismatch: false };
    h.reply = (req) => {
      if (req.type === "save_games") return { type: "save_games", games: [], emulators: ["DuckStation"] };
      if (req.type === "save_config" && req.on) return { type: "failed", code: "unavailable", reason: "fechado" };
      return GENERAL;
    };
    const p = savesBridge();
    expect((await p.overview()).emulators[0].saves).toBeNull();

    await p.setEmulator("duckstation", { saves: false });
    h.reply = (req) => (req.type === "save_games" ? { type: "save_games", games: [], emulators: ["DuckStation"] } : GENERAL);
    const o = await p.overview();
    expect(o.emulators[0].saves).toBe(false);
  });
});
