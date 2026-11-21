import { describe, expect, it } from "vitest";
import { alphaBounds } from "./useTrimmedLogo";

function rgba(w: number, h: number, on: [number, number][], alpha = 255) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (const [x, y] of on) d[(y * w + x) * 4 + 3] = alpha;
  return d;
}

describe("alphaBounds", () => {
  it("acha a caixa dos pixels visíveis", () => {
    expect(alphaBounds(rgba(10, 6, [[2, 1], [7, 4]]), 10, 6)).toEqual({ x: 2, y: 1, w: 6, h: 4 });
  });
  it("toda transparente devolve null", () => {
    expect(alphaBounds(rgba(4, 4, []), 4, 4)).toBeNull();
  });
  it("sombra quase invisível não conta", () => {
    expect(alphaBounds(rgba(4, 4, [[0, 0]], 5), 4, 4)).toBeNull();
  });
});

describe("logo recortado na CSP", () => {
  // O recorte vira `blob:`; sem ele em img-src a imagem é bloqueada e o título fica vazio.
  it("img-src libera blob: no app e no dev", async () => {
    const conf = (await import("../../src-tauri/tauri.conf.json")).default as {
      app: { security: { csp: string; devCsp: string } };
    };
    for (const csp of [conf.app.security.csp, conf.app.security.devCsp]) {
      const imgSrc = csp.split(";").find((d) => d.trim().startsWith("img-src")) ?? "";
      expect(imgSrc.split(/\s+/)).toContain("blob:");
    }
  });
});
