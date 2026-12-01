/**
 * Provedor de exemplo do backup de saves: os jogos, emuladores e slots do mock 2026-11-28, em memória.
 * shortcut: some quando a ponte do prisma-link (S2) entrar no lugar, por `setSavesProvider`.
 */
import type { SaveEmulator, SaveGame, SaveSlot, SavesBridge, SavesOverview, SavesProvider } from "../data/saves";
import { SaveError, SLOTS_DEFAULT, steamModeOf, trimSlots, type SaveConfig } from "../data/saves";

export interface SampleOptions {
  bridge?: SavesBridge;
  prismaOpen?: boolean;
  driveError?: boolean;
  /** Sem nenhum jogo com backup. */
  empty?: boolean;
  /** Jogos no Drive ainda sem vínculo local. */
  driveGames?: string[];
  /** Espera de cada pedido, em ms (o Drive de verdade leva segundos). */
  delay?: number;
}

const MB = 1024 * 1024;
const PC = "PC-SALA";
const NB = "NOTEBOOK";
// O arquivo que a nuvem da Steam traz de volta na amostra (`steamBack`).
const STEAM_BACK = "save_r0.sav";

/** Hoje (ou `days` atrás) às `hh:mm`, em segundos. */
function at(days: number, hh: number, mm: number): number {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hh, mm, 10, 0);
  return Math.floor(d.getTime() / 1000);
}

/** Os 11 slots do mock, do mais novo para o mais velho: [dias atrás, hora, minuto, PC, antes de restaurar]. */
const BASE: [number, number, number, string, boolean?][] = [
  [0, 21, 42, PC],
  [1, 23, 10, NB],
  [1, 19, 5, PC],
  [2, 22, 14, PC],
  [3, 0, 31, NB],
  [5, 14, 3, PC, true],
  [6, 21, 50, PC],
  [6, 18, 20, PC],
  [7, 23, 58, NB],
  [9, 20, 12, PC],
  [11, 22, 40, PC],
];

const zip = (iso: number, pc: string) => {
  const d = new Date(iso * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())} - ${pc}.zip`;
};

function slotsFor(g: SaveGame, mb: number): SaveSlot[] {
  if (g.state === "nopath") return [];
  return BASE.map(([days, h, m, pc, bef], i) => {
    const t = at(days, h, m);
    // Hades: o mais novo é do NOTEBOOK; Silksong: o NOTEBOOK subiu e este PC também mudou.
    const who = i === 0 && (g.state === "newer" || g.state === "conflict") ? NB : i === 1 && g.state === "newer" ? PC : pc;
    return {
      name: zip(t, who),
      at: t,
      pc: who,
      size: Math.round(mb * 0.55 * (1 - i * 0.012) * MB),
      beforeRestore: !!bef,
      sameAsLocal: g.state === "newer" ? i === 1 : g.state !== "conflict" && i === 0,
      // Elden Ring: o mais velho foi fixado com nome, para a tela mostrar os dois.
      label: g.name === "Elden Ring" && i === BASE.length - 1 ? "Antes do Malenia" : null,
      pinned: g.name === "Elden Ring" && i === BASE.length - 1,
    };
  });
}

function games(): [SaveGame, number][] {
  const g = (o: Partial<SaveGame> & Pick<SaveGame, "name" | "source" | "state">, mb: number): [SaveGame, number] => [
    {
      gameId: null,
      keep: null,
      savePath: null,
      fromPcgw: true,
      steamMode: null,
      steamCloudOffAt: null,
      last: null,
      slotCount: 0,
      driveBytes: 0,
      ...o,
    },
    mb,
  ];
  return [
    g({ name: "Elden Ring", source: "Steam", state: "ok", last: { at: at(0, 21, 42), pc: PC }, savePath: "%APPDATA%\\EldenRing\\<user-id>" }, 38),
    g({ name: "Hades II", source: "Steam", state: "newer", last: { at: at(1, 23, 10), pc: NB }, remote: { at: at(1, 23, 10), pc: NB }, steamMode: "launcherOnly", steamCloudOffAt: at(8, 12, 0), savePath: "%USERPROFILE%\\Saved Games\\Hades II" }, 4),
    g({ name: "Hollow Knight: Silksong", source: "Steam", state: "conflict", keep: 20, last: { at: at(0, 19, 2), pc: PC }, remote: { at: at(0, 21, 42), pc: NB }, localChangedAt: at(0, 19, 2), steamMode: "launcherOnly", steamCloudOffAt: at(23, 12, 0), savePath: "%USERPROFILE%\\AppData\\LocalLow\\Team Cherry\\Hollow Knight Silksong\\<user-id>" }, 2),
    g({ name: "Stardew Valley", source: "GOG", state: "up", last: { at: at(0, 21, 30), pc: PC }, uploading: Math.round(6.6 * MB), savePath: "%APPDATA%\\StardewValley\\Saves" }, 12),
    g({ name: "Breath of Fire IV", source: "Recomp", state: "ok", last: { at: at(2, 22, 14), pc: PC }, savePath: "<path-to-game>\\saves" }, 1),
    g({ name: "The Witcher 3", source: "GOG", state: "nopath", fromPcgw: false }, 0),
  ];
}

function emulators(): SaveEmulator[] {
  return [
    {
      id: "duckstation",
      name: "DuckStation",
      version: "0.1-7465",
      saves: true,
      states: true,
      hasStates: true,
      dir: "%USERPROFILE%\\Documents\\DuckStation",
      last: { at: at(0, 20, 11), pc: PC },
      // O state mais novo veio do NOTEBOOK, com outra versão: a tela avisa.
      stateFrom: { pc: NB, version: "0.1-7390" },
      files: [
        { name: "memcards\\shared_card_1.mcd", kind: "save", changedAt: at(0, 20, 11), pc: PC },
        { name: "savestates\\SLUS-01324_1.sav", kind: "state", changedAt: at(1, 22, 38), pc: NB },
        { name: "memcards\\shared_card_2.mcd", kind: "save", changedAt: at(1, 22, 40), pc: NB },
      ],
    },
    {
      id: "pcsx2",
      name: "PCSX2",
      version: "2.2.0",
      saves: true,
      states: false,
      hasStates: true,
      dir: "%USERPROFILE%\\Documents\\PCSX2",
      last: { at: at(1, 22, 40), pc: NB },
      stateFrom: null,
      files: [
        { name: "memcards\\Mcd001.ps2", kind: "save", changedAt: at(1, 22, 40), pc: NB },
        { name: "memcards\\Mcd002.ps2", kind: "save", changedAt: at(4, 19, 15), pc: PC },
      ],
    },
    { id: "retroarch", name: "RetroArch", version: "1.21.0", saves: null, states: false, hasStates: true, dir: "<RetroArch>", last: null, stateFrom: null, files: [] },
    { id: "dolphin", name: "Dolphin", version: "2412", saves: false, states: false, hasStates: true, dir: "%APPDATA%\\Dolphin Emulator", last: null, stateFrom: null, files: [] },
    // Sem pasta de save state: a tela não oferece os states.
    { id: "cemu", name: "Cemu", version: "2.6", saves: null, states: false, hasStates: false, dir: "%APPDATA%\\Cemu\\mlc01\\usr\\save", last: null, stateFrom: null, files: [] },
    // Guarda ao lado da ROM: sem pasta até ela escolher.
    { id: "melonds", name: "melonDS", version: "1.0", saves: null, states: false, hasStates: false, dir: "", last: null, stateFrom: null, files: [] },
  ];
}

export function sampleSaves(o: SampleOptions = {}): SavesProvider {
  const delay = o.delay ?? 700;
  const wait = () => new Promise<void>((r) => setTimeout(r, delay));
  const list = o.empty ? [] : games();
  const state = {
    config: { pc: PC, keepDefault: SLOTS_DEFAULT, syncBeforeLaunch: true, steamMode: "together" } as SaveConfig,
    games: list.map(([g]) => g),
    emus: emulators(),
    slots: new Map(list.map(([g, mb]) => [g.name, slotsFor(g, mb)])),
  };
  const game = (name: string) => {
    const g = state.games.find((x) => x.name === name);
    if (!g) throw new Error(`jogo sem backup: ${name}`);
    return g;
  };
  // Conta e tamanho saem dos slots, como o Prisma faria lendo o Drive.
  const sync = (g: SaveGame) => {
    const s = state.slots.get(g.name) ?? [];
    g.slotCount = s.filter((x) => !x.beforeRestore && !x.pinned).length;
    g.driveBytes = s.reduce((n, x) => n + x.size, 0);
  };
  state.games.forEach(sync);
  // A troca religa um Steam Cloud que o Prisma tinha desligado: a amostra finge que a nuvem tem um arquivo a mais.
  const religa = (g: SaveGame) => g.steamCloudOffAt !== null && steamModeOf(g, state.config) === "together";
  // O Prisma liga ou desliga o Steam Cloud do jogo conforme o modo que vale para ele.
  const applyMode = (g: SaveGame) => {
    const m = steamModeOf(g, state.config);
    g.steamCloudOffAt = m === "launcherOnly" ? (g.steamCloudOffAt ?? Math.floor(Date.now() / 1000)) : null;
  };

  return {
    async overview(): Promise<SavesOverview> {
      if (delay) await new Promise((r) => setTimeout(r, Math.min(delay, 150)));
      return structuredClone({
        bridge: o.bridge ?? "ready",
        prismaOpen: o.prismaOpen ?? true,
        driveErrorAt: o.driveError ? at(0, 21, 42) : null,
        steamRunning: true,
        canDownload: true,
        prismaVersion: "1.0",
        oldPrisma: null,
        config: state.config,
        games: state.games,
        emulators: state.emus,
        driveGames: o.driveGames ?? [],
      });
    },
    async slots(name) {
      return structuredClone(state.slots.get(name) ?? []);
    },
    async backup(name) {
      await wait();
      const g = game(name);
      const now = Math.floor(Date.now() / 1000);
      const prev = state.slots.get(name) ?? [];
      const slot: SaveSlot = { name: zip(now, state.config.pc), at: now, pc: state.config.pc, size: prev[0]?.size ?? 21 * MB, beforeRestore: false, sameAsLocal: true, label: null, pinned: false };
      const next = trimSlots([slot, ...prev.map((s) => ({ ...s, sameAsLocal: false }))], g.keep ?? state.config.keepDefault);
      state.slots.set(name, next);
      Object.assign(g, { state: "ok", last: { at: now, pc: state.config.pc }, remote: undefined, uploading: undefined });
      sync(g);
      return slot;
    },
    async restore(name, slotName) {
      await wait();
      const g = game(name);
      const now = Math.floor(Date.now() / 1000);
      const prev = state.slots.get(name) ?? [];
      const target = prev.find((s) => s.name === slotName);
      if (!target) throw new Error(`slot não existe: ${slotName}`);
      const before: SaveSlot = { name: zip(now, state.config.pc), at: now, pc: state.config.pc, size: prev.find((s) => s.sameAsLocal)?.size ?? target.size, beforeRestore: true, sameAsLocal: false, label: null, pinned: false };
      state.slots.set(name, [before, ...prev.map((s) => ({ ...s, sameAsLocal: s.name === slotName }))]);
      Object.assign(g, { state: "ok", remote: undefined, localChangedAt: undefined });
      // Junto com a Steam: o Steam Cloud fica desligado até a Steam fechar de novo (aí o Prisma religa e a Steam sobe este save).
      const together = steamModeOf(g, state.config) === "together";
      if (together) g.steamCloudOffAt = now;
      sync(g);
      // Slot mais velho que o último: finge um save criado depois dele, que só a nuvem tem. O "Antes de
      // restaurar" (o Desfazer) é o save de agora há pouco: tem tudo.
      const older = !target.beforeRestore && prev.some((s) => !s.beforeRestore && s.at > target.at);
      return { before, steamBack: together && older ? [STEAM_BACK] : [] };
    },
    async setSlot(name, slotName, patch) {
      const s = (state.slots.get(name) ?? []).find((x) => x.name === slotName);
      if (!s) throw new Error(`slot não existe: ${slotName}`);
      Object.assign(s, patch);
      sync(game(name));
    },
    // Silksong (conflito) pergunta; Hades II (mais novo no outro PC) baixa; o resto já está em dia.
    async sync(name) {
      await wait();
      const g = game(name);
      const slots = state.slots.get(name) ?? [];
      const newest = slots.find((s) => !s.beforeRestore);
      if (g.state === "conflict" && newest) return { kind: "ask", localChangedAt: g.localChangedAt ?? newest.at, slot: structuredClone(newest) };
      if (g.state === "newer" && newest) {
        slots.forEach((s) => (s.sameAsLocal = s === newest));
        Object.assign(g, { state: "ok", remote: undefined });
        return { kind: "downloaded", slot: structuredClone(newest) };
      }
      return { kind: "upToDate" };
    },
    async download(name, slotName, dest) {
      await wait();
      if (!(state.slots.get(name) ?? []).some((s) => s.name === slotName)) throw new SaveError("not_found");
      return `${dest.replace(/[\\/]+$/, "")}\\${name.replace(/[<>:"/\\|?*]/g, "")} - ${slotName.replace(/\.zip$/, "")}.zip`;
    },
    async setConfig(patch) {
      Object.assign(state.config, patch);
      if (!patch.steamMode) return [];
      const back = state.games.filter((g) => g.steamMode === null && religa(g)).map((g) => `${g.name}: ${STEAM_BACK}`);
      state.games.filter((g) => g.steamMode === null).forEach(applyMode);
      return back;
    },
    async enable(n) {
      await wait();
      const now = Math.floor(Date.now() / 1000);
      const g: SaveGame = {
        ...n,
        keep: null,
        fromPcgw: n.savePath !== null,
        steamMode: null,
        steamCloudOffAt: n.source === "Steam" && state.config.steamMode === "launcherOnly" ? now : null,
        state: n.savePath ? "up" : "nopath",
        last: null,
        slotCount: 0,
        driveBytes: 0,
      };
      state.games.push(g);
      // Desligar não apaga os slots: religar acha os que já estão no Drive.
      if (!state.slots.has(g.name)) state.slots.set(g.name, []);
    },
    async setGame(name, patch) {
      const g = game(name);
      // Desligar o backup religa o Steam Cloud que o Prisma tinha desligado.
      let back = patch.on === false && g.source === "Steam" && g.steamCloudOffAt !== null;
      if (patch.on === false) state.games = state.games.filter((x) => x !== g);
      if (patch.keep !== undefined) g.keep = patch.keep;
      if (patch.savePath !== undefined) Object.assign(g, { savePath: patch.savePath, fromPcgw: false, state: g.state === "nopath" ? "ok" : g.state });
      if (patch.steamMode !== undefined) {
        g.steamMode = patch.steamMode;
        back ||= religa(g);
        applyMode(g);
      }
      return back ? [STEAM_BACK] : [];
    },
    async setEmulator(id, patch) {
      const e = state.emus.find((x) => x.id === id);
      if (!e) return;
      if (patch.dir !== undefined) e.dir = patch.dir;
      if (patch.saves !== undefined) e.saves = patch.saves && !!e.dir;
      if (patch.states !== undefined) e.states = patch.states && e.hasStates && !!e.dir;
    },
    async backupEmulator(id) {
      await wait();
      const e = state.emus.find((x) => x.id === id);
      if (!e) return;
      e.last = { at: Math.floor(Date.now() / 1000), pc: state.config.pc };
      if (e.states && e.files.some((f) => f.kind === "state")) e.stateFrom = { pc: state.config.pc, version: e.version };
    },
    async syncEmulator() {
      await wait();
    },
    async openPrisma() {},
    async openFolder() {},
  };
}
