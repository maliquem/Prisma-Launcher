import type {
  AudioDevice,
  FpsLimit,
  GameOptions,
  HdrMode,
  PadOptions,
  PrismaOptions,
  ReplayResolution,
  ShareMode,
} from "./types";

export const FPS_MIN = 20;
export const FPS_MAX = 1023;
export const FPS_STEPS = [30, 60, 90, 120, 144, 165, 240];
export const REPLAY_SECS = [15, 30, 60, 120] as const;
export const RESOLUTIONS: ReplayResolution[] = ["native", "1080p", "1440p", "2160p"];
const HDR_MODES: HdrMode[] = ["default", "off", "auto", "auto10", "rtx", "prisma"];

export interface OptionItem<T extends string = string> {
  value: T;
  label: string;
}

export const hasCap = (caps: readonly string[] | null | undefined, cap: string) => !!caps?.includes(cap);

/** O que o Prisma anuncia de HDR e shaders: cada linha da interface só aparece com a sua capacidade. */
export function hdrCaps(caps: readonly string[]) {
  const has = (c: string) => caps.includes(c);
  const c = {
    mode: has("hdr.mode"),
    native: has("hdr.native"),
    shaders: has("shaders"),
    preset: has("shaders.preset"),
  };
  return { ...c, any: Object.values(c).some(Boolean), nvidia: has("nvidia") };
}

/** Modos da lista: o RTX HDR só com placa NVIDIA (o Prisma recusa sem ela), e fica se já for o do jogo. */
export function hdrModes(nvidia: boolean, current: HdrMode): HdrMode[] {
  return HDR_MODES.filter((m) => m !== "rtx" || nvidia || current === "rtx");
}

/** Nome do preset sem pasta nem `.slangp`; o da biblioteca leva a pasta (`..\x` é do jogador). */
export function presetLabel(p: string): string {
  const parts = p.split(/[\\/]/);
  const name = (parts.pop() ?? p).replace(/\.slangp$/i, "");
  const dir = parts.pop();
  return dir && dir !== ".." ? `${name} · ${dir}` : name;
}

/** Lista do seletor: "nenhum" primeiro; o preset do jogo entra mesmo que o Prisma tenha cortado a lista. */
export function presetOptions(
  g: Pick<GameOptions, "shaderPreset" | "shaderPresets">,
  none: string,
): OptionItem[] {
  const list = !g.shaderPreset || g.shaderPresets.includes(g.shaderPreset) ? g.shaderPresets : [g.shaderPreset, ...g.shaderPresets];
  return [{ value: "", label: none }, ...list.map((p) => ({ value: p, label: presetLabel(p) }))];
}

/** Lista do equalizador: "padrão do aparelho" primeiro; mantém o perfil salvo mesmo se sumiu da lista. */
export function eqOptions(
  g: Pick<GameOptions, "eqProfile" | "eqProfiles"> | null | undefined,
  def: string,
): OptionItem[] {
  const cur = g?.eqProfile ?? "";
  const list = g?.eqProfiles ?? [];
  const full = !cur || list.includes(cur) ? list : [cur, ...list];
  return [{ value: "", label: def }, ...full.map((p) => ({ value: p, label: p }))];
}

export const nativeValue = (v: boolean | null) => (v === null ? "auto" : v ? "on" : "off");
export const nativeParse = (v: string) => (v === "auto" ? null : v === "on");
export const nativeOptions = (t: (k: string) => string): OptionItem<"auto" | "on" | "off">[] => [
  { value: "auto", label: t("prisma.hdr.nativeAuto") },
  { value: "on", label: t("prisma.hdr.nativeOn") },
  { value: "off", label: t("prisma.hdr.nativeOff") },
];

export const autoHdrValue = (v: boolean | null): "windows" | "on" | "off" =>
  v === null ? "windows" : v ? "on" : "off";
export const autoHdrParse = (v: string): boolean | null => (v === "windows" ? null : v === "on");
export const autoHdrOptions = (t: (k: string) => string): OptionItem<"off" | "windows" | "on">[] => [
  { value: "off", label: t("prisma.off") },
  { value: "windows", label: t("prisma.autoHdrWindows") },
  { value: "on", label: t("prisma.on") },
];

/** Garante `""` ("Padrão do Windows") na cabeça e preserva dispositivo salvo se desconectado. */
export function deviceOptions(
  devices: readonly AudioDevice[] | null | undefined,
  defaultLabel: string,
  currentId?: string,
): OptionItem[] {
  const list = (devices ?? []).filter((d) => d.id !== "");
  const out: OptionItem[] = [{ value: "", label: defaultLabel }];
  if (currentId && currentId !== "" && !list.some((d) => d.id === currentId)) {
    out.push({ value: currentId, label: currentId });
  }
  return [...out, ...list.map((d) => ({ value: d.id, label: d.name }))];
}

export function powerPlanOptions(power: PrismaOptions["power"] | null | undefined, autoLabel: string): OptionItem[] {
  const plans = power?.plans ?? [];
  const fixed = power?.fixed ?? "";
  const list = plans.map((p) => ({ value: p.id, label: p.name }));
  if (fixed && !plans.some((p) => p.id === fixed)) {
    list.push({ value: fixed, label: fixed });
  }
  return [{ value: "", label: autoLabel }, ...list];
}

export function padProfileOptions(pad: PadOptions | null | undefined, noneLabel: string): OptionItem[] {
  const profiles = pad?.profiles ?? [];
  const active = pad?.active ?? "";
  const list = [...profiles];
  if (active && !list.includes(active)) list.push(active);
  return [
    ...(active === "" ? [{ value: "", label: noneLabel }] : []),
    ...list.map((p) => ({ value: p, label: p })),
  ];
}

export function fpsCycleOptions(t: (k: string) => string, current?: FpsLimit): OptionItem[] {
  const nums = [30, 60, 120, 144];
  if (current && typeof current === "object" && !nums.includes(current.manual)) {
    nums.push(current.manual);
    nums.sort((a, b) => a - b);
  }
  return [
    { value: "off", label: t("prisma.off") },
    { value: "auto", label: t("prisma.fpsAuto") },
    ...nums.map((n) => ({ value: String(n), label: `${n} FPS` })),
  ];
}

export function volumeCycleOptions(t: (k: string) => string, current?: number | null): OptionItem[] {
  const nums = [40, 60, 80, 100];
  if (current != null && !nums.includes(current)) {
    nums.push(current);
    nums.sort((a, b) => a - b);
  }
  return [
    { value: "none", label: t("tv.opt.noVolume") },
    ...nums.map((n) => ({ value: String(n), label: `${n}%` })),
  ];
}

export function replaySecsOptions(
  t: (k: string, vars?: Record<string, string | number>) => string,
  current?: number,
): OptionItem[] {
  const secs: number[] = [...REPLAY_SECS];
  if (current != null && current > 0 && !secs.includes(current)) {
    secs.push(current);
    secs.sort((a, b) => a - b);
  }
  return secs.map((s) => ({ value: String(s), label: t("prisma.secs", { n: s }) }));
}

export function replayTargetOptions(t: (k: string) => string): OptionItem<ShareMode>[] {
  return [
    { value: "screen", label: t("prisma.shareScreen") },
    { value: "game", label: t("prisma.shareGame") },
  ];
}

export function replayResolutionOptions(t: (k: string) => string): OptionItem<ReplayResolution>[] {
  return RESOLUTIONS.map((r) => ({ value: r, label: r === "native" ? t("prisma.native") : r }));
}

export const replayRangeOptions = (): OptionItem<"sdr" | "hdr">[] => [
  { value: "sdr", label: "SDR" },
  { value: "hdr", label: "HDR" },
];

/** Estado de gravação compartilhado entre Desktop, Overlay e TV. */
export function recordingState(
  caps: readonly string[] | null | undefined,
  opts: Pick<PrismaOptions, "recording" | "recordingTarget" | "gameRunning"> | null | undefined,
  g: Pick<GameOptions, "recording" | "recordingTarget"> | null | undefined,
  preferredTarget: ShareMode,
  recSince: number | null = null,
) {
  const canScreen = hasCap(caps, "capture.record_screen");
  const canWindow = hasCap(caps, "capture.record_window");
  const recording = !!(g?.recording ?? opts?.recording) || recSince !== null;
  const target: ShareMode = recording
    ? (g?.recordingTarget ?? opts?.recordingTarget ?? (canScreen && preferredTarget === "screen" ? "screen" : canWindow ? "game" : "screen"))
    : canScreen && canWindow
      ? preferredTarget
      : canWindow
        ? "game"
        : "screen";
  const cap = target === "game" ? "capture.record_window" : "capture.record_screen";
  const sendTarget: ShareMode =
    recording && !hasCap(caps, cap) ? (canScreen ? "screen" : "game") : target;
  const sendCap = sendTarget === "game" ? "capture.record_window" : "capture.record_screen";
  const canRecord = recording
    ? hasCap(caps, sendCap)
    : hasCap(caps, cap) && (target !== "game" || !!opts?.gameRunning);
  return { recording, target, sendTarget, canScreen, canWindow, canRecord };
}
