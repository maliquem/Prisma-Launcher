// Cores e traços da Gema (docs/logo/gerar.py). Usada por LogoMotion e PrismaMark.

const HUES = [20, 55, 85, 145, 235, 300]; // vermelho, laranja, amarelo, verde, azul, roxo
const FACE = [0, 2, 2, 1, 1, 0]; // fatia -> face do cubo: 0 topo, 1 esquerda, 2 direita
const FACET = [0.025, 0.025, -0.025, 0.025, -0.025, -0.025];
const AJUSTE: Record<number, number[]> = { 20: [-0.07, 0.06], 300: [-0.03, 0.04] };

export const GEM_PALETTES = ["vermelho", "laranja", "amarelo", "verde", "azul", "roxo"] as const;

function oklch(L: number, C: number, h: number): string {
  for (;;) {
    const a = C * Math.cos((h * Math.PI) / 180);
    const b = C * Math.sin((h * Math.PI) / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    if (rgb.every((v) => v >= -0.001 && v <= 1.001)) {
      const enc = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
      return "#" + rgb.map((v) => Math.round(Math.min(1, Math.max(0, enc(v))) * 255).toString(16).padStart(2, "0")).join("");
    }
    C -= 0.005;
  }
}

/** light-dark() segue o color-scheme do tema, inclusive se ele só for aplicado com a animação já tocando. */
const themed = (light: string, dark: string) => `light-dark(${light}, ${dark})`;

/** Gema colorida: cada fatia com a sua cor. */
export const RAINBOW = HUES.map((h, i) => {
  const f = FACE[i];
  return themed(oklch([0.88, 0.79, 0.7][f], [0.08, 0.11, 0.14][f], h), oklch([0.92, 0.84, 0.76][f], [0.07, 0.1, 0.13][f], h));
});

/** Gema de uma cor: MONO[k] são as seis fatias no matiz k. */
export const MONO = HUES.map((h) => {
  const [dl, dc] = AJUSTE[h] ?? [0, 0];
  return FACE.map((f, i) => {
    const l = FACET[i] + dl;
    return themed(
      oklch([0.86, 0.76, 0.66][f] + l, [0.11, 0.14, 0.16][f] + dc, h),
      oklch([0.92, 0.82, 0.72][f] + l, [0.1, 0.13, 0.15][f] + dc, h),
    );
  });
});

export const HEX = [[32, 6], [54.5, 19], [54.5, 45], [32, 58], [9.5, 45], [9.5, 19]] as const;
export const SLICES = HEX.map((p, i) => `M32,32 L${p} L${HEX[(i + 1) % 6]} Z`);
// Hexágono de fundo um pouco menor que as fatias (0,94), para não fazer halo na borda.
export const BACK = `M${HEX.map(([x, y]) => [32 + (x - 32) * 0.94, 32 + (y - 32) * 0.94].join(",")).join(" L")} Z`;

/** Variáveis CSS das seis fatias + fundo da Gema para a paleta ativa (arco-íris para prisma/custom). */
export function gemVars(palette: string): Record<string, string> {
  const k = GEM_PALETTES.indexOf(palette as (typeof GEM_PALETTES)[number]);
  const slices = k >= 0 ? MONO[k] : RAINBOW;
  const out: Record<string, string> = { "--gem-back": k >= 0 ? slices[3] : slices[4] };
  for (let i = 0; i < 6; i++) out[`--gem-${i}`] = slices[i];
  return out;
}
