import { beforeEach, expect, test, vi } from "vitest";

vi.mock("../../data/api", () => ({
  listEmulators: vi.fn(async () => [
    { id: 1, name: "DuckStation", preset: "duckstation", exe: "", profiles: [{ id: 7, name: "Padrão", platforms: ["ps1"] }] },
  ]),
  emulatorDefaults: vi.fn(async () => ({ ps1: 7 })),
}));

import { setLang, t } from "../../data/i18n";
import { setSavesProvider } from "../../data/saves";
import { sampleSaves } from "../../data/savesSample";
import { launchStateWarning } from "./EmuSaves";

beforeEach(() => setLang("pt-BR"));

const ps1 = { kind: "emulator", rom: "X:\ff7.chd", profile: null, platform: "ps1" } as const;

test("abrir jogo de emulador avisa quando o save state veio de outra versão", async () => {
  setSavesProvider(sampleSaves({ delay: 0 }));
  expect(await launchStateWarning(ps1, t)).toMatch(/NOTEBOOK.*0\.1-7390/);
  // Perfil sem backup de saves, jogo de PC ou Prisma ausente: nada.
  expect(await launchStateWarning({ ...ps1, platform: "snes" }, t)).toBeNull();
  expect(await launchStateWarning(undefined, t)).toBeNull();
  setSavesProvider(sampleSaves({ delay: 0, bridge: "noPrisma" }));
  expect(await launchStateWarning(ps1, t)).toBeNull();
});
