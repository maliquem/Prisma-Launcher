import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
const TOKENS = join(SRC, "ui", "tokens.css");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

const tokens = () => readFileSync(TOKENS, "utf8");

/** Declarações `prop:` nos CSS de `src`, com o arquivo, ignorando comentários. */
function declarations(prop: string, skipTokens = false): { file: string; value: string }[] {
  return walk(SRC)
    .filter((f) => f.endsWith(".css") && !(skipTokens && f === TOKENS))
    .flatMap((f) => {
      const css = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      const re = new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;]+);`, "g");
      return [...css.matchAll(re)].map((m) => ({
        file: relative(SRC, f),
        value: m[1].replace(/\s+/g, " ").trim(),
      }));
    });
}

const MOTION_TOKENS: [string, string][] = [
  ["--duration-stagger", "40ms"],
  ["--duration-micro", "80ms"],
  ["--duration-quick", "150ms"],
  ["--duration-fast", "250ms"],
  ["--duration-medium", "350ms"],
  ["--duration-slow", "400ms"],
  ["--duration-very-slow", "500ms"],
  ["--duration-exit", "160ms"],
  ["--duration-enter", "280ms"],
  ["--duration-glide", "300ms"],
  ["--stagger-step", "14ms"],
  ["--ease-smooth-out", "cubic-bezier(0.22, 1, 0.36, 1)"],
  ["--ease-in-out", "ease-in-out"],
  ["--ease-out", "ease-out"],
  ["--ease-linear", "linear"],
  ["--ease-bounce", "cubic-bezier(0.34, 1.36, 0.64, 1)"],
  ["--radius-pill", "999px"],
  ["--radius-sm", "4px"],
  ["--radius-xs", "3px"],
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("tokens de movimento (Plano 5, spec 7)", () => {
  it("tokens de movimento existem com os valores da spec", () => {
    const css = tokens();
    for (const [name, value] of MOTION_TOKENS) {
      expect(css, name).toMatch(new RegExp(`${name}:\\s*${escape(value)};`));
    }
    expect(css).toMatch(/--font-display:\s*"Sora", var\(--font-sans\);/);
  });

  it("a troca de cor vale para toda a interface, com especificidade zero", () => {
    const css = tokens();
    expect(css).toMatch(/:where\(body \*\)[\s\S]*?\{\s*transition: var\(--tx-color\);/);
    expect(css).toMatch(/--tx-color:[^;]*color var\(--transition-color\)/);
    expect(css).toMatch(/--transition-color:\s*var\(--duration-fast\);/);
  });

  it("nenhum atalho transition apaga a troca de cor", () => {
    const bad = declarations("transition").filter((t) => !t.value.includes("var(--tx-color)"));
    expect(bad).toEqual([]);
  });

  it("nenhuma duração ou curva literal em transition/animation", () => {
    const literal = /\d+m?s\b|cubic-bezier\(|\b(?:ease|ease-in|ease-out|ease-in-out|linear)\b/;
    const bad = ["transition", "transition-duration", "animation"]
      .flatMap((p) => declarations(p, true))
      .map((d) => ({ ...d, rest: d.value.replace(/var\([^)]*\)/g, "") }))
      .filter((d) => literal.test(d.rest))
      .map((d) => `${d.file}: ${d.value}`);
    expect(bad).toEqual([]);
  });

  it("reduced motion zera todas as durações", () => {
    const block = tokens().match(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*:root\s*\{([^}]*)\}/);
    expect(block).not.toBeNull();
    for (const [name] of MOTION_TOKENS.filter(([n]) => n.startsWith("--duration-") || n === "--stagger-step")) {
      expect(block![1], name).toMatch(new RegExp(`${name}:\\s*0ms;`));
    }
  });

  it("reduced motion zera também os tempos do overlay (--ov-*)", () => {
    const css = readFileSync(join(SRC, "overlay", "overlay.css"), "utf8");
    const names = [...css.matchAll(/(--ov-\d+):\s*\d+ms;/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(0);
    const block = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.ov\s*\{([^}]*)\}/);
    expect(block).not.toBeNull();
    for (const name of names) expect(block![1], name).toMatch(new RegExp(`${name}:\\s*0ms;`));
  });
});
