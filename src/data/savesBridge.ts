/**
 * Ponte fina para o serviço de saves do núcleo (`crates/launcher-core/src/saves.rs`).
 */
import * as api from "./api";
import { isCommandError } from "./errors";
import { SaveError, type SaveFailCode, type SavesProvider } from "./saves";

const CODES: ReadonlySet<string> = new Set([
  "no_login",
  "drive",
  "not_found",
  "steam_open",
  "invalid",
  "failed",
  "not_supported",
  "busy",
  "disabled",
]);

export function toSaveError(e: unknown): unknown {
  if (isCommandError(e) && e.code === "save_failed") {
    const sc = String(e.params.saveCode ?? "failed");
    return new SaveError(CODES.has(sc) ? (sc as SaveFailCode) : "failed", String(e.params.reason ?? sc));
  }
  return e;
}

async function call<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    throw toSaveError(e);
  }
}

export function savesBridge(): SavesProvider {
  return {
    overview: () => call(api.savesOverview()),
    slots: (game) => call(api.savesSlots(game)),
    backup: (game) => call(api.savesBackup(game)),
    restore: (game, slot) => call(api.savesRestore(game, slot)),
    setSlot: (game, slot, patch) => call(api.savesSetSlot(game, slot, patch)),
    sync: (game) => call(api.savesSync(game)),
    download: (game, slot, dest) => call(api.savesDownload(game, slot, dest)),
    setConfig: (patch) => call(api.savesSetConfig(patch)),
    enable: (game) => call(api.savesEnable(game)),
    setGame: (game, patch) => call(api.savesSetGame(game, patch)),
    setEmulator: (id, patch) => call(api.savesSetEmulator(id, patch)),
    backupEmulator: (id) => call(api.savesBackupEmulator(id)),
    syncEmulator: (id) => call(api.savesSyncEmulator(id)),
    openPrisma: () => call(api.savesOpenPrisma()),
    openFolder: (game) => call(api.savesOpenFolder(game)),
  };
}
