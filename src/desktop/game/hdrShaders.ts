import type { GameOptions, HdrMode } from "../../data/types";

const MODES: HdrMode[] = ["default", "off", "auto", "auto10", "rtx", "prisma"];

/** O que o Prisma anuncia de HDR e shaders: cada linha da interface só aparece com a sua capacidade. */
export function hdrCaps(caps: string[]) {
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
  return MODES.filter((m) => m !== "rtx" || nvidia || current === "rtx");
}

/** Nome do preset sem pasta nem `.slangp`; o da biblioteca leva a pasta (`..\x` é do jogador). */
export function presetLabel(p: string): string {
  const parts = p.split(/[\\/]/);
  const name = (parts.pop() ?? p).replace(/\.slangp$/i, "");
  const dir = parts.pop();
  return dir && dir !== ".." ? `${name} · ${dir}` : name;
}

/** Lista do seletor: "nenhum" primeiro; o preset do jogo entra mesmo que o Prisma tenha cortado a lista. */
export function presetOptions(g: Pick<GameOptions, "shaderPreset" | "shaderPresets">, none: string) {
  const list = !g.shaderPreset || g.shaderPresets.includes(g.shaderPreset) ? g.shaderPresets : [g.shaderPreset, ...g.shaderPresets];
  return [{ value: "", label: none }, ...list.map((p) => ({ value: p, label: presetLabel(p) }))];
}

/** Lista do equalizador: "padrão do aparelho" primeiro; mantém o perfil salvo mesmo se sumiu da lista. */
export function eqOptions(g: Pick<GameOptions, "eqProfile" | "eqProfiles"> | null | undefined, def: string) {
  const cur = g?.eqProfile ?? "";
  const list = g?.eqProfiles ?? [];
  const full = !cur || list.includes(cur) ? list : [cur, ...list];
  return [{ value: "", label: def }, ...full.map((p) => ({ value: p, label: p }))];
}

/** `null` é "detectar sozinho" (o Prisma apaga o que o hook achou). */
export const nativeValue = (v: boolean | null) => (v === null ? "auto" : v ? "on" : "off");
export const nativeParse = (v: string) => (v === "auto" ? null : v === "on");

/** As três escolhas do HDR próprio do jogo, com os nomes da interface. */
export const nativeOptions = (t: (k: string) => string) =>
  (["auto", "on", "off"] as const).map((value) => ({
    value,
    label: t(value === "auto" ? "prisma.hdr.nativeAuto" : value === "on" ? "prisma.hdr.nativeOn" : "prisma.hdr.nativeOff"),
  }));
