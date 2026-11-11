import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

/** Declarações `transition:` (o atalho), com o arquivo, ignorando comentários. */
function transitions(): { file: string; value: string }[] {
  return walk(SRC)
    .filter((f) => f.endsWith(".css"))
    .flatMap((f) => {
      const css = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      return [...css.matchAll(/(?:^|[;{\s])transition\s*:\s*([^;]+);/g)].map((m) => ({
        file: relative(SRC, f),
        value: m[1].replace(/\s+/g, " ").trim(),
      }));
    });
}

describe("transição de cor de 250 ms (spec visual §6)", () => {
  it("vale para toda a interface, com especificidade zero", () => {
    const tokens = readFileSync(join(SRC, "ui", "tokens.css"), "utf8");
    expect(tokens).toMatch(/:where\(body \*\)[\s\S]*?\{\s*transition: var\(--tx-color\);/);
    expect(tokens).toMatch(/--tx-color:[^;]*color var\(--transition-color\)/);
    expect(tokens).toMatch(/--transition-color: 250ms/);
  });

  it("nenhum atalho transition apaga a troca de cor", () => {
    const bad = transitions().filter((t) => !t.value.includes("var(--tx-color)"));
    expect(bad).toEqual([]);
  });

  it("respeita prefers-reduced-motion", () => {
    const tokens = readFileSync(join(SRC, "ui", "tokens.css"), "utf8");
    expect(tokens).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*:root\s*\{\s*--transition-color: 0ms;/,
    );
  });
});
