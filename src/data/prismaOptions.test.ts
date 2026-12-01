import { describe, expect, test } from "vitest";
import {
  autoHdrOptions,
  autoHdrParse,
  autoHdrValue,
  deviceOptions,
  eqOptions,
  fpsCycleOptions,
  hdrCaps,
  hdrModes,
  nativeOptions,
  nativeParse,
  nativeValue,
  padProfileOptions,
  powerPlanOptions,
  presetLabel,
  presetOptions,
  recordingState,
  replayRangeOptions,
  replayResolutionOptions,
  replaySecsOptions,
  replayTargetOptions,
  volumeCycleOptions,
} from "./prismaOptions";

const t = (k: string, vars?: Record<string, string | number>) =>
  vars?.n !== undefined ? `${k}:${vars.n}` : k;

describe("prismaOptions", () => {
  test("hdrCaps e hdrModes incluem rtx só com nvidia e preservam valor atual", () => {
    const caps = hdrCaps(["hdr.mode", "hdr.native", "shaders", "shaders.preset"]);
    expect(caps).toEqual({
      mode: true,
      native: true,
      shaders: true,
      preset: true,
      any: true,
      nvidia: false,
    });
    expect(hdrModes(false, "default")).toEqual(["default", "off", "auto", "auto10", "prisma"]);
    expect(hdrModes(true, "default")).toEqual(["default", "off", "auto", "auto10", "rtx", "prisma"]);
    expect(hdrModes(false, "rtx")).toEqual(["default", "off", "auto", "auto10", "rtx", "prisma"]);
  });

  test("presetLabel e presetOptions preservam preset fora da lista", () => {
    expect(presetLabel("..\\meu.slangp")).toBe("meu");
    expect(presetLabel("crt\\meu.slangp")).toBe("meu · crt");
    expect(
      presetOptions({ shaderPreset: "custom\\foo.slangp", shaderPresets: ["a\\bar.slangp"] }, "Nenhum"),
    ).toEqual([
      { value: "", label: "Nenhum" },
      { value: "custom\\foo.slangp", label: "foo · custom" },
      { value: "a\\bar.slangp", label: "bar · a" },
    ]);
  });

  test("eqOptions inclui padrão e perfil atual ausente", () => {
    expect(eqOptions(null, "Desligado")).toEqual([{ value: "", label: "Desligado" }]);
    expect(eqOptions({ eqProfile: "FPS", eqProfiles: ["Cinema"] }, "Desligado")).toEqual([
      { value: "", label: "Desligado" },
      { value: "FPS", label: "FPS" },
      { value: "Cinema", label: "Cinema" },
    ]);
  });

  test("autoHdr e native convertem ida e volta", () => {
    expect(autoHdrValue(null)).toBe("windows");
    expect(autoHdrValue(true)).toBe("on");
    expect(autoHdrValue(false)).toBe("off");
    expect(autoHdrParse("windows")).toBeNull();
    expect(autoHdrParse("on")).toBe(true);
    expect(autoHdrParse("off")).toBe(false);
    expect(autoHdrOptions(t).map((o) => o.value)).toEqual(["off", "windows", "on"]);

    expect(nativeValue(null)).toBe("auto");
    expect(nativeParse("auto")).toBeNull();
    expect(nativeParse("off")).toBe(false);
    expect(nativeOptions(t).map((o) => o.value)).toEqual(["auto", "on", "off"]);
  });

  test("deviceOptions garante '' na cabeça sem duplicar e preserva dispositivo desconectado", () => {
    expect(
      deviceOptions(
        [
          { id: "", name: "Ignorar", default: true },
          { id: "spk1", name: "Alto-falante", default: false },
        ],
        "Padrão do Windows",
      ),
    ).toEqual([
      { value: "", label: "Padrão do Windows" },
      { value: "spk1", label: "Alto-falante" },
    ]);
    expect(
      deviceOptions([{ id: "spk1", name: "Alto-falante", default: false }], "Padrão do Windows", "usb-old"),
    ).toEqual([
      { value: "", label: "Padrão do Windows" },
      { value: "usb-old", label: "usb-old" },
      { value: "spk1", label: "Alto-falante" },
    ]);
  });

  test("powerPlanOptions e padProfileOptions lidam com valor atual ausente e ativo vazio", () => {
    expect(
      powerPlanOptions({ active: "", fixed: "custom-guid", plans: [{ id: "bal", name: "Equilibrado" }] }, "Auto"),
    ).toEqual([
      { value: "", label: "Auto" },
      { value: "bal", label: "Equilibrado" },
      { value: "custom-guid", label: "custom-guid" },
    ]);

    expect(padProfileOptions({ active: "", profiles: ["P1"], mapping: false, stopped: false, bridge: false }, "Nenhum")).toEqual([
      { value: "", label: "Nenhum" },
      { value: "P1", label: "P1" },
    ]);
    expect(padProfileOptions({ active: "P1", profiles: ["P1", "P2"], mapping: false, stopped: false, bridge: false }, "Nenhum")).toEqual([
      { value: "P1", label: "P1" },
      { value: "P2", label: "P2" },
    ]);
  });

  test("fpsCycleOptions, volumeCycleOptions e replay helpers incluem valores extras", () => {
    expect(fpsCycleOptions(t, { manual: 90 }).map((o) => o.value)).toEqual([
      "off",
      "auto",
      "30",
      "60",
      "90",
      "120",
      "144",
    ]);
    expect(volumeCycleOptions(t, 75).map((o) => o.value)).toEqual(["none", "40", "60", "75", "80", "100"]);
    expect(replaySecsOptions(t, 45).map((o) => o.value)).toEqual(["15", "30", "45", "60", "120"]);
    expect(replayTargetOptions(t).map((o) => o.value)).toEqual(["screen", "game"]);
    expect(replayResolutionOptions(t).map((o) => o.value)).toEqual(["native", "1080p", "1440p", "2160p"]);
    expect(replayRangeOptions().map((o) => o.value)).toEqual(["sdr", "hdr"]);
  });

  test("recordingState respeita jogo rodando e fallback ao parar gravação", () => {
    expect(
      recordingState(
        ["capture.record_window"],
        { recording: false, recordingTarget: null, gameRunning: false },
        null,
        "screen",
      ),
    ).toMatchObject({ recording: false, target: "game", canRecord: false });

    expect(
      recordingState(
        ["capture.record_screen"],
        { recording: true, recordingTarget: "game", gameRunning: true },
        null,
        "screen",
      ),
    ).toMatchObject({ recording: true, target: "game", sendTarget: "screen", canRecord: true });
  });
});
