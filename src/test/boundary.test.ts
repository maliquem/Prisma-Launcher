import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

describe("fronteira do Tauri", () => {
  it("só src/data importa @tauri-apps", () => {
    const offenders = walk(SRC)
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .map((f) => relative(SRC, f))
      // Testes podem falsificar o IPC do Tauri; a regra vale para o código da interface.
      .filter((f) => !f.startsWith(`data${sep}`) && !/\.test\.tsx?$/.test(f))
      .filter((f) => /@tauri-apps/.test(readFileSync(join(SRC, f), "utf8")));
    expect(offenders).toEqual([]);
  });
});
