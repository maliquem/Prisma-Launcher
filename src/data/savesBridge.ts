/**
 * A ponte real do backup de saves: os pedidos `Save*` vão ao Prisma pelo `prisma-link` (comando `prisma_save`, que
 * espera o trabalho terminar). O Prisma não lista os jogos com backup, então a lista, a pasta de cada um, o "antes de
 * abrir" e o que a tela mostra sem perguntar ao Drive (último slot, quantos, tamanho) ficam no Launcher, na
 * configuração `saves.launcher`.
 */
import * as api from "./api";
import { normalize } from "../desktop/library";
import type { Emulator } from "./types";
import {
  SaveError,
  SLOTS_DEFAULT,
  SOURCE_LABEL,
  type SaveEmulator,
  type SaveFailCode,
  type SaveGame,
  type SaveSlot,
  type SaveStamp,
  type SavesOverview,
  type SavesProvider,
  type SteamBack,
  type SteamMode,
} from "./saves";

const KEY = "saves.launcher";

interface LocalGame {
  gameId: number | null;
  source: string;
  savePath: string | null;
  fromPcgw: boolean;
  last: SaveStamp | null;
  slotCount: number;
  driveBytes: number;
  /** Quando o Launcher viu o Steam Cloud desligado (a ponte só manda `steam_cloud_off`). */
  offAt: number | null;
  /** Jogo descoberto no Drive cujo `save_config on: true` ainda precisa rodar após o primeiro sync/alteração. */
  needsEnable?: boolean;
}

interface LocalEmu {
  saves: boolean | null;
  states: boolean;
  /** Pasta dos saves escolhida à mão; `null` = a do emulador. */
  dir: string | null;
  last: SaveStamp | null;
  stateFrom: { pc: string; version: string } | null;
}

interface Local {
  syncBeforeLaunch: boolean;
  /** O último geral lido do Prisma, para a tela com ele fechado. */
  pc: string;
  keepDefault: number;
  steamMode: SteamMode;
  driveErrorAt: number | null;
  /** Um pedido voltou `no_login` (o `SaveConfig` não confere o login); sai no próximo pedido que passe. */
  noLogin: boolean;
  games: Record<string, LocalGame>;
  /** Jogos no Drive que a usuária desligou neste PC, para não voltar sozinhos. */
  dismissedGames?: string[];
  /** Pelo preset do emulador. */
  emus: Record<string, LocalEmu>;
}

const blank = (): Local => ({
  syncBeforeLaunch: true,
  pc: "",
  keepDefault: SLOTS_DEFAULT,
  steamMode: "together",
  driveErrorAt: null,
  noLogin: false,
  games: {},
  dismissedGames: [],
  emus: {},
});

/**
 * Os emuladores do backup (`emulators::saves::save_dirs`) e o nome deles no Drive. melonDS, mGBA, bsnes e simple64
 * guardam ao lado da ROM sem a chave da config: a tela pede a pasta à mão. O xemu fica de fora (o save fica dentro da
 * imagem do HD).
 */
const EMU_NAMES: Record<string, string> = {
  duckstation: "DuckStation",
  pcsx2: "PCSX2",
  ppsspp: "PPSSPP",
  dolphin: "Dolphin",
  cemu: "Cemu",
  ryujinx: "Ryujinx",
  eden: "Eden",
  azahar: "Azahar",
  snes9x: "Snes9x",
  mesen: "Mesen",
  flycast: "Flycast",
  xenia: "Xenia",
  retroarch: "RetroArch",
  melonds: "melonDS",
  mgba: "mGBA",
  bsnes: "bsnes",
  simple64: "simple64",
};

const now = () => Math.floor(Date.now() / 1000);

async function load(): Promise<Local> {
  const raw = await api.getSetting(KEY).catch(() => null);
  try {
    return { ...blank(), ...(raw ? (JSON.parse(raw) as Partial<Local>) : {}) };
  } catch {
    return blank();
  }
}

// Uma gravação de cada vez: o backup ao fechar e uma mudança na tela ao mesmo tempo não se apagam.
let chain: Promise<unknown> = Promise.resolve();
function update(fn: (l: Local) => void): Promise<void> {
  const p = chain.then(async () => {
    const l = await load();
    fn(l);
    await api.setSetting(KEY, JSON.stringify(l));
  });
  chain = p.catch(() => {});
  return p;
}

type Raw = { type: string } & Record<string, unknown>;
type RawSlot = {
  name: string;
  taken_at: number;
  pc: string;
  size: number;
  before_restore?: boolean;
  same_as_local?: boolean;
  label?: string | null;
  pinned?: boolean;
};

const CODES: readonly SaveFailCode[] = [
  "no_login",
  "drive",
  "not_found",
  "steam_open",
  "invalid",
  "failed",
  "not_supported",
  "busy",
  "disabled",
];
const failure = (code: unknown, reason: unknown) =>
  new SaveError(CODES.includes(code as SaveFailCode) ? (code as SaveFailCode) : "failed", String(reason ?? code));

/** Versões >= 2.4.0 alinham `caps` com `funcs_off`: sem `saves` aqui significa Backup desligado, não Prisma antigo. */
function hasFuncsOff(version: string | null | undefined): boolean {
  const m = /^v?(\d+)\.(\d+)/.exec(version ?? "");
  if (!m) return false;
  const maj = Number(m[1]);
  return maj > 2 || (maj === 2 && Number(m[2]) >= 4);
}

/** Os pedidos que o Prisma só atende com a conta do Google. */
const NEED_LOGIN = new Set(["save_backup", "save_sync", "save_slots", "save_restore", "save_slot_edit", "save_download"]);

/**
 * Um pedido ao Prisma; `failed` (na hora ou no fim do trabalho) vira `SaveError`. O Drive fora do ar e a falta de
 * login ficam anotados; um pedido com login que passa tira a anotação.
 */
async function ask(req: Raw, start = true): Promise<Raw> {
  const r = await api.prismaSave(req, start);
  const failed = r.type === "failed" || (r.type === "save_job" && (r.state === "failed" || r.state === "unknown"));
  if (failed) {
    const err = failure(r.state === "unknown" ? "failed" : r.code, r.reason ?? "trabalho perdido");
    if (err.code === "drive") await update((l) => void (l.driveErrorAt ??= now()));
    if (err.code === "no_login") await update((l) => void (l.noLogin = true));
    throw err;
  }
  if (NEED_LOGIN.has(req.type) && (await load()).noLogin) await update((l) => void (l.noLogin = false));
  return r;
}

/** Liga o backup do jogo no Prisma. Sem login, o Prisma aceita mas descarta o trabalho (`job: 0`): vira `no_login`. */
async function turnOn(target: Record<string, unknown>, ignoreSteamOpen = false): Promise<void> {
  const r = await ask({ type: "save_config", target, on: true });
  if (!r.job) {
    await update((l) => void (l.noLogin = true));
    throw new SaveError("no_login");
  }
  await finish(r, ignoreSteamOpen);
}

/** Ativa no Prisma um jogo descoberto no Drive depois da primeira ação que resolve os arquivos locais. */
async function ensureEnabled(game: string, target: Record<string, unknown>): Promise<void> {
  if (!(await load()).games[game]?.needsEnable) return;
  await turnOn(target, true);
  await update((x) => void (x.games[game] && delete x.games[game].needsEnable));
}

/** Um trabalho que o `SaveConfig` abriu (`job`): espera o fim. */
async function finish(r: Raw, ignoreSteamOpen = false): Promise<void> {
  if (!r.job) return;
  try {
    await ask({ type: "save_status", job: r.job });
  } catch (e) {
    // A troca que mexe no Steam Cloud com a Steam aberta: o Prisma refaz sozinho com ela fechada.
    if (!(ignoreSteamOpen && e instanceof SaveError && e.code === "steam_open")) throw e;
  }
}

const slotOf = (s: RawSlot): SaveSlot => ({
  name: s.name,
  at: s.taken_at,
  pc: s.pc,
  size: s.size,
  beforeRestore: !!s.before_restore,
  sameAsLocal: !!s.same_as_local,
  label: s.label || null,
  pinned: !!s.pinned,
});

const toMode = (m: unknown): SteamMode => (m === "launcher_only" ? "launcherOnly" : "together");
const wireMode = (m: SteamMode) => (m === "launcherOnly" ? "launcher_only" : "together");

/** `SaveGame` do prisma-link: a pasta portátil, a pasta do jogo instalado e o app da Steam. */
async function saveGame(name: string, g: Pick<LocalGame, "gameId" | "savePath">) {
  const d = g.gameId !== null ? await api.getGame(g.gameId).catch(() => null) : null;
  return {
    name,
    paths: g.savePath ? [g.savePath] : [],
    install_dir: d?.installDir ?? "",
    // shortcut: o appid só sai da loja principal da entrada; Steam como loja secundária fica sem desligar o Steam Cloud.
    steam_appid: d?.source === "steam" ? Number(d.sourceId) || 0 : 0,
  };
}

function gameOf(l: Local, name: string): LocalGame {
  const g = l.games[name];
  if (!g) throw new SaveError("invalid", `jogo sem backup: ${name}`);
  return g;
}

const gameTarget = async (l: Local, name: string) => ({ kind: "game", ...(await saveGame(name, gameOf(l, name))) });

async function emuTarget(l: Local, id: string) {
  const e = l.emus[id];
  const dirs = await api.emulatorSaveDirs(id, e?.dir ?? null);
  return {
    kind: "emulator",
    name: EMU_NAMES[id] ?? id,
    saves: e?.saves ? (dirs.saves ?? "") : "",
    // Vazio = sem states: só vai a pasta quando o emulador tem uma.
    states: e?.saves && e.states && dirs.states ? dirs.states : "",
    version: dirs.version,
  };
}

/** O slot novo no resumo da tela (sem esperar o próximo `SaveSlots`). */
function counted(g: LocalGame, s: SaveSlot) {
  g.last = { at: s.at, pc: s.pc };
  if (!s.beforeRestore && !s.pinned) g.slotCount += 1;
  g.driveBytes += s.size;
}

function summarizeSlots(slots: SaveSlot[]) {
  const newest = slots.find((s) => !s.beforeRestore) ?? slots[0];
  return {
    last: newest ? { at: newest.at, pc: newest.pc } : null,
    slotCount: slots.filter((s) => !s.beforeRestore && !s.pinned).length,
    driveBytes: slots.reduce((n, s) => n + s.size, 0),
  };
}

function markDismissed(l: Local, name: string, on: boolean) {
  const key = normalize(name);
  const rest = (l.dismissedGames ?? []).filter((x) => normalize(x) !== key);
  l.dismissedGames = on ? [...rest, name] : rest;
}

async function pickPcgwPath(gameId: number): Promise<string | null> {
  const pcgw = await api.getGamePcgw?.(gameId).catch(() => null);
  const saves = pcgw?.data?.saves ?? [];
  return (saves.find((s) => s.system === "Windows") ?? saves[0])?.path ?? null;
}

/** Os emuladores do Launcher que o backup conhece (um por preset). */
function knownEmus(emus: Emulator[]): Emulator[] {
  const seen = new Set<string>();
  return emus.filter((e) => e.preset && EMU_NAMES[e.preset] && e.exe.trim() && !seen.has(e.preset) && seen.add(e.preset));
}

export function savesBridge(): SavesProvider {
  let backupDisabled = false;
  const offlineOrOld = (
    base: SavesOverview,
    st: Awaited<ReturnType<typeof api.prismaStatus>>,
  ): SavesOverview | null => {
    if (!st.installed) {
      backupDisabled = false;
      return { ...base, bridge: "noPrisma", oldPrisma: null };
    }
    if (!st.connected || st.caps.includes("saves")) return null;
    if (!st.protocolMismatch && hasFuncsOff(st.appVersion)) {
      backupDisabled = true;
      return { ...base, bridge: "disabled", prismaOpen: true, prismaVersion: st.appVersion ?? "", oldPrisma: null };
    }
    backupDisabled = false;
    return {
      ...base,
      bridge: "noPrisma",
      prismaOpen: true,
      prismaVersion: st.appVersion ?? "",
      oldPrisma: { version: st.appVersion ?? "", mismatch: !!st.protocolMismatch },
    };
  };

  return {
    async overview(): Promise<SavesOverview> {
      const [status0, l, emus, steamRunning] = await Promise.all([
        api.prismaStatus(),
        load(),
        api.listEmulators().catch(() => [] as Emulator[]),
        api.steamRunning().catch(() => false),
      ]);
      // O Hello guarda as capacidades de quando o Prisma abriu: com Backup desligado, refaz a conexão
      // para enxergar logo se a usuária acabou de ligá-lo nas Configurações do Prisma.
      const st =
        status0.connected && !status0.caps.includes("saves") && !status0.protocolMismatch && hasFuncsOff(status0.appVersion) && api.prismaReconnect
          ? await api.prismaReconnect().catch(() => status0)
          : status0;
      const used = Object.keys(l.games).length > 0 || Object.values(l.emus).some((e) => e.saves);
      const base: SavesOverview = {
        bridge: "ready",
        prismaOpen: st.connected,
        driveErrorAt: l.driveErrorAt,
        steamRunning,
        canDownload: st.caps.includes("saves.download"),
        prismaVersion: st.appVersion ?? "",
        oldPrisma: null,
        config: { pc: l.pc, keepDefault: l.keepDefault, syncBeforeLaunch: l.syncBeforeLaunch, steamMode: l.steamMode },
        games: [],
        emulators: [],
        driveGames: [],
      };
      const blocked = offlineOrOld(base, st);
      if (blocked) return blocked;
      // Fechado e sem nada ligado: não abre o Prisma só para mostrar a tela vazia (o Jogar também lê este resumo).
      // shortcut: o `SaveConfig` não confere o login; a falta dele aparece no primeiro pedido que precisa (ou ao ligar um jogo).
      let general: Raw | null = null;
      if (st.connected || used) {
        try {
          general = await ask({ type: "save_config" });
        } catch (e) {
          if (e instanceof SaveError && e.code === "no_login") {
            backupDisabled = false;
            return { ...base, bridge: "noLogin" };
          }
          if (e instanceof SaveError && e.code === "disabled") {
            backupDisabled = true;
            return { ...base, bridge: "disabled", prismaOpen: true };
          }
          if (e instanceof SaveError) throw e;
          // Pode ter acabado de abrir em --background com a função Backup desligada (sem cap::SAVES) ou sem suporte.
          const after = await api.prismaStatus().catch(() => null);
          const afterBlocked = after ? offlineOrOld(base, after) : null;
          if (afterBlocked) return afterBlocked;
          // Não abriu (ou caiu): a lista daqui com o aviso de Prisma fechado.
        }
      }
      backupDisabled = false;
      // Faltou o login antes: confere de novo (sem login o Prisma responde na hora, sem ir ao Drive).
      if (general && l.noLogin) {
        const probe = await ask({ type: "save_slots", game: Object.keys(l.games)[0] ?? "" }, false).catch((e: unknown) => e);
        if (probe instanceof SaveError && probe.code === "no_login") return { ...base, bridge: "noLogin" };
        if (probe instanceof Error) await update((x) => void (x.noLogin = false));
      }
      const config = general
        ? {
            pc: String(general.pc),
            keepDefault: Number(general.keep_default) || SLOTS_DEFAULT,
            syncBeforeLaunch: l.syncBeforeLaunch,
            steamMode: toMode(general.steam_mode_default),
          }
        : base.config;

      const initialGameKeys = new Set(Object.keys(l.games));
      const initialEmuSaves = Object.fromEntries(Object.entries(l.emus).map(([id, e]) => [id, e.saves]));
      const driveGames: string[] = [];
      if (general && st.caps.includes("saves.games")) {
        let remote: Raw | null = null;
        try {
          remote = await ask({ type: "save_games" }, false);
        } catch (e) {
          if (e instanceof SaveError && e.code === "no_login") {
            backupDisabled = false;
            return { ...base, bridge: "noLogin" };
          }
          if (e instanceof SaveError && e.code === "disabled") {
            backupDisabled = true;
            return { ...base, bridge: "disabled", prismaOpen: true };
          }
          if (!(e instanceof SaveError)) throw e;
        }
        if (remote) {
          const remoteGames = Array.isArray(remote.games) ? remote.games.map(String) : [];
          const remoteEmus = new Set(
            (Array.isArray(remote.emulators) ? remote.emulators : [])
              .map((x) => String(x).trim().toLowerCase())
              .filter(Boolean),
          );
          for (const emu of knownEmus(emus)) {
            const id = emu.preset as string;
            if (l.emus[id]?.saves != null || !remoteEmus.has(EMU_NAMES[id].toLowerCase())) continue;
            const dirs = await api.emulatorSaveDirs(id, l.emus[id]?.dir ?? null).catch(() => null);
            if (!dirs?.saves) continue;
            const linked = await ask(
              {
                type: "save_config",
                target: { kind: "emulator", name: EMU_NAMES[id], saves: dirs.saves, states: "", version: dirs.version },
                on: true,
              },
              false,
            ).then(
              () => true,
              () => false,
            );
            if (!linked) continue;
            l.emus[id] = {
              saves: true,
              states: false,
              dir: l.emus[id]?.dir ?? null,
              last: l.emus[id]?.last ?? null,
              stateFrom: l.emus[id]?.stateFrom ?? null,
            };
          }
          const known = new Set(Object.keys(l.games).map(normalize));
          const dismissed = new Set((l.dismissedGames ?? []).map(normalize));
          const unseen = remoteGames.filter((name) => !known.has(normalize(name)) && !dismissed.has(normalize(name)));
          if (unseen.length > 0) {
            const lib = (await api.listGames?.().catch(() => [])) ?? [];
            const byName = new Map<string, (typeof lib)[number]>();
            for (const item of lib) {
              if (!item.installed || item.hidden) continue;
              const k = normalize(item.name);
              if (!byName.has(k)) byName.set(k, item);
            }
            const matched: { name: string; m: (typeof lib)[number] }[] = [];
            for (const name of unseen) {
              const key = normalize(name);
              if (known.has(key)) continue;
              known.add(key);
              const m = byName.get(key);
              if (!m) {
                driveGames.push(name);
              } else {
                matched.push({ name, m });
              }
            }
            const resolved = await Promise.all(
              matched.map(async ({ name, m }) => {
                const [savePath, sr] = await Promise.all([
                  pickPcgwPath(m.id),
                  ask({ type: "save_slots", game: name }, false).catch((e: unknown) => {
                    if (e instanceof SaveError && (e.code === "no_login" || e.code === "disabled")) throw e;
                    return null;
                  }),
                ]);
                const summary = sr
                  ? summarizeSlots(((sr.slots as RawSlot[]) ?? []).map(slotOf))
                  : { last: null as SaveStamp | null, slotCount: 0, driveBytes: 0 };
                return { name, m, savePath, summary };
              }),
            ).catch((e: unknown) => {
              if (e instanceof SaveError && e.code === "no_login") {
                backupDisabled = false;
                return "noLogin" as const;
              }
              if (e instanceof SaveError && e.code === "disabled") {
                backupDisabled = true;
                return "disabled" as const;
              }
              throw e;
            });
            if (resolved === "noLogin") return { ...base, bridge: "noLogin" };
            if (resolved === "disabled") return { ...base, bridge: "disabled", prismaOpen: true };
            for (const { name, m, savePath, summary } of resolved) {
              l.games[name] = {
                gameId: m.id,
                source: SOURCE_LABEL[m.source] ?? "PC",
                savePath,
                fromPcgw: savePath !== null,
                last: summary.last,
                slotCount: summary.slotCount,
                driveBytes: summary.driveBytes,
                offAt: null,
                ...(savePath !== null ? { needsEnable: true } : {}),
              };
            }
          }
        }
      }

      const names = Object.keys(l.games);
      const per = await Promise.all(
        names.map(async (name) =>
          general ? ask({ type: "save_config", target: await gameTarget(l, name) }, false).catch(() => null) : null,
        ),
      );
      const offAt: Record<string, number | null> = {};
      const games: SaveGame[] = names.map((name, i) => {
        const g = l.games[name];
        const c = per[i];
        const off = c ? !!c.steam_cloud_off : g.offAt !== null;
        offAt[name] = off ? (g.offAt ?? now()) : null;
        return {
          name,
          gameId: g.gameId,
          source: g.source,
          keep: c && typeof c.keep === "number" ? c.keep : null,
          savePath: g.savePath,
          fromPcgw: g.fromPcgw,
          steamMode: c?.steam_mode ? toMode(c.steam_mode) : null,
          steamCloudOffAt: offAt[name],
          // shortcut: "mais novo em outro PC" e "conflito" só se sabem no `SaveSync` (ao abrir); a lista mostra em dia.
          state: g.savePath ? "ok" : "nopath",
          last: g.last,
          slotCount: g.slotCount,
          driveBytes: g.driveBytes,
        };
      });

      const emulators: SaveEmulator[] = await Promise.all(
        knownEmus(emus).map(async (emu) => {
          const id = emu.preset as string;
          const e = l.emus[id];
          const dirs = await api.emulatorSaveDirs(id, e?.dir ?? null).catch(() => null);
          return {
            id,
            name: EMU_NAMES[id],
            version: dirs?.version ?? "",
            saves: e?.saves ?? null,
            states: !!e?.states && !!dirs?.states,
            hasStates: !!dirs?.states,
            dir: e?.dir ?? dirs?.saves ?? "",
            last: e?.last ?? null,
            stateFrom: e?.stateFrom ?? null,
            // shortcut: o Prisma não lista os arquivos do Drive; a lista é a da pasta daqui (sem o PC).
            files: dirs?.files ?? [],
          };
        }),
      );

      const changed =
        general && (config.pc !== l.pc || config.keepDefault !== l.keepDefault || config.steamMode !== l.steamMode);
      const offChanged = names.some((n) => initialGameKeys.has(n) && offAt[n] !== l.games[n].offAt);
      const newlyAddedGames = names.filter((n) => !initialGameKeys.has(n));
      const newlyAddedEmus = Object.keys(l.emus).filter((id) => l.emus[id]?.saves && initialEmuSaves[id] == null);
      if (changed || offChanged || newlyAddedGames.length > 0 || newlyAddedEmus.length > 0)
        await update((x) => {
          if (general) Object.assign(x, { pc: config.pc, keepDefault: config.keepDefault, steamMode: config.steamMode });
          for (const n of names) if (x.games[n] && offAt[n] !== undefined) x.games[n].offAt = offAt[n];
          for (const n of newlyAddedGames) if (!x.games[n]) x.games[n] = l.games[n];
          for (const id of newlyAddedEmus) if (x.emus[id]?.saves == null) x.emus[id] = l.emus[id];
        });
      return { ...base, bridge: "ready", prismaOpen: st.connected || general !== null, config, games, emulators, driveGames };
    },

    async slots(game) {
      const r = await ask({ type: "save_slots", game });
      const slots = ((r.slots as RawSlot[]) ?? []).map(slotOf);
      const summary = summarizeSlots(slots);
      await update((l) => {
        l.driveErrorAt = null;
        const g = l.games[game];
        if (!g) return;
        Object.assign(g, summary);
      });
      return slots;
    },

    async backup(game) {
      const target = await gameTarget(await load(), game);
      const r = await ask({ type: "save_backup", target });
      const slot = r.slot ? slotOf(r.slot as RawSlot) : null;
      await update((l) => {
        l.driveErrorAt = null;
        if (slot && l.games[game]) counted(l.games[game], slot);
      });
      await ensureEnabled(game, target);
      return slot;
    },

    async restore(game, slot) {
      const l = await load();
      // O Prisma só cria o "antes de restaurar" se o save daqui não for igual a um slot; sendo, o desfazer volta a ele.
      const same = await ask({ type: "save_slots", game })
        .then((s) => ((s.slots as RawSlot[]) ?? []).find((x) => x.same_as_local))
        .catch(() => undefined);
      const sg = await saveGame(game, gameOf(l, game));
      const r = await ask({ type: "save_restore", game: sg, slot });
      // shortcut: sem save nenhum na pasta não há o que voltar; o desfazer restaura o mesmo slot (não muda nada).
      const before: SaveSlot = r.slot
        ? slotOf(r.slot as RawSlot)
        : same
          ? slotOf(same)
          : { name: slot, at: now(), pc: l.pc, size: 0, beforeRestore: true, sameAsLocal: false, label: null, pinned: false };
      if (r.slot) await update((x) => void (x.games[game] && counted(x.games[game], before)));
      await ensureEnabled(game, { kind: "game", ...sg });
      return { before, steamBack: (r.steam_back as SteamBack) ?? [] };
    },

    async setSlot(game, slot, patch) {
      // Aqui `null` apaga o nome; na ponte é `""` (ausente = não mexe).
      const label = patch.label === undefined ? undefined : (patch.label ?? "");
      await ask({ type: "save_slot_edit", game, slot, label, pinned: patch.pinned });
    },

    async sync(game) {
      const target = await gameTarget(await load(), game);
      const r = await ask({ type: "save_sync", target });
      if (r.state === "ask") return { kind: "ask", localChangedAt: Number(r.local_changed), slot: slotOf(r.slot as RawSlot) };
      await ensureEnabled(game, target);
      if (!r.slot) return { kind: "upToDate" };
      const slot = slotOf(r.slot as RawSlot);
      await update((l) => void (l.games[game] && (l.games[game].last = { at: slot.at, pc: slot.pc })));
      return { kind: "downloaded", slot };
    },

    async download(game, slot, dest) {
      const r = await ask({ type: "save_download", game, slot, dest });
      return String(r.path ?? "");
    },

    async setConfig(patch) {
      if (patch.syncBeforeLaunch !== undefined) await update((l) => void (l.syncBeforeLaunch = patch.syncBeforeLaunch as boolean));
      if (patch.pc !== undefined) {
        const r = await ask({ type: "save_config", pc: patch.pc });
        await update((l) => void (l.pc = String(r.pc || patch.pc)));
      }
      if (patch.keepDefault !== undefined) {
        const r = await ask({ type: "save_config", keep: patch.keepDefault });
        await finish(r);
      }
      if (patch.steamMode === undefined) return [];
      const r = await ask({ type: "save_config", steam_mode: wireMode(patch.steamMode) });
      await finish(r, true);
      return (r.steam_back as SteamBack) ?? [];
    },

    async enable(n) {
      const target = { kind: "game", ...(await saveGame(n.name, n)) };
      // Sem pasta, fica só na lista do Launcher (`nopath`); liga no Prisma quando ela escolher a pasta.
      if (n.savePath) await turnOn(target);
      await update((l) => {
        markDismissed(l, n.name, false);
        const prev = l.games[n.name];
        l.games[n.name] = {
          gameId: n.gameId,
          source: n.source,
          savePath: n.savePath,
          fromPcgw: n.savePath !== null,
          last: prev?.last ?? null,
          slotCount: prev?.slotCount ?? 0,
          driveBytes: prev?.driveBytes ?? 0,
          offAt: null,
        };
      });
    },

    async setGame(game, patch) {
      const l = await load();
      const g = { ...gameOf(l, game) };
      if (patch.savePath !== undefined) Object.assign(g, { savePath: patch.savePath, fromPcgw: false });
      const target = { kind: "game", ...(await saveGame(game, g)) };
      let back: SteamBack = [];
      if (patch.on === false) {
        const r = await ask({ type: "save_config", target, on: false });
        back = (r.steam_back as SteamBack) ?? [];
        await finish(r, true);
        await update((x) => {
          markDismissed(x, game, true);
          delete x.games[game];
        });
        return back;
      }
      if (patch.on) await update((x) => markDismissed(x, game, false));
      // Pasta nova (ou a primeira): liga de novo, e o primeiro slot sai dela.
      if (patch.savePath !== undefined || patch.on) {
        await turnOn(target);
        await update((x) => void (x.games[game] && delete x.games[game].needsEnable));
      } else if (g.savePath) {
        await ensureEnabled(game, target);
      }
      if (patch.savePath !== undefined) await update((x) => void (x.games[game] && Object.assign(x.games[game], { savePath: g.savePath, fromPcgw: false })));
      if (patch.keep !== undefined) await finish(await ask({ type: "save_config", target, keep: patch.keep ?? 0 }));
      if (patch.steamMode !== undefined) {
        const r = await ask({ type: "save_config", target, steam_mode: patch.steamMode === null ? "general" : wireMode(patch.steamMode) });
        back = (r.steam_back as SteamBack) ?? [];
        await finish(r, true);
      }
      return back;
    },

    async setEmulator(id, patch) {
      // Sem a pasta não há o que ligar: nunca vai pasta vazia ao Prisma.
      if (patch.saves || patch.states) {
        const dirs = await api.emulatorSaveDirs(id, patch.dir ?? (await load()).emus[id]?.dir ?? null);
        if (!dirs.saves) patch = { ...patch, saves: patch.saves === undefined ? undefined : false, states: false };
        else if (!dirs.states) patch = { ...patch, states: false };
      }
      const wasOn = !!(await load()).emus[id]?.saves;
      await update((l) => {
        const e = (l.emus[id] ??= { saves: null, states: false, dir: null, last: null, stateFrom: null });
        if (patch.saves !== undefined) e.saves = patch.saves;
        if (patch.states !== undefined) e.states = patch.states;
        if (patch.dir !== undefined) e.dir = patch.dir;
      });
      if (patch.saves === undefined && patch.states === undefined && patch.dir === undefined) return;
      const l = await load();
      // Desligado antes e depois (sem pasta, ou só trocou a pasta): o Prisma não tem nada a mudar.
      if (!wasOn && !l.emus[id]?.saves) return;
      await finish(await ask({ type: "save_config", target: await emuTarget(l, id), on: !!l.emus[id]?.saves }));
    },

    async backupEmulator(id) {
      const l = await load();
      const r = await ask({ type: "save_backup", target: await emuTarget(l, id) });
      await update((x) => {
        const e = x.emus[id];
        if (!e) return;
        e.last = { at: now(), pc: x.pc };
        if (r.state_from !== undefined) e.stateFrom = (r.state_from as LocalEmu["stateFrom"]) ?? null;
      });
    },

    async syncEmulator(id) {
      const l = await load();
      const r = await ask({ type: "save_sync", target: await emuTarget(l, id) });
      await update((x) => {
        const e = x.emus[id];
        if (e && r.state_from !== undefined) e.stateFrom = (r.state_from as LocalEmu["stateFrom"]) ?? null;
      });
    },

    async openPrisma() {
      const st = await api.prismaStatus().catch(() => null);
      if (!backupDisabled && st?.connected && st.caps.includes("page.backup")) {
        await api.prismaOpenPage("backup");
      } else {
        await api.prismaShowBackup();
      }
    },

    async openFolder(game) {
      const l = await load();
      const g = gameOf(l, game);
      if (!g.savePath) throw new SaveError("not_found");
      const d = g.gameId !== null ? await api.getGame(g.gameId).catch(() => null) : null;
      await api.openSaveFolder(g.savePath, d?.installDir ?? "");
    },
  };
}
