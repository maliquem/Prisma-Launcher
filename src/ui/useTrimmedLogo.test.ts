import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { alphaBounds, fitScale, MAX_LOGOS, useTrimmedLogo } from "./useTrimmedLogo";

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

describe("fitScale", () => {
  it("logo enorme é reduzido para caber em 2048", () => {
    expect(fitScale(8640, 4889)).toBeCloseTo(2048 / 8640);
    expect(fitScale(3795, 6281)).toBeCloseTo(2048 / 6281);
  });
  it("logo comum fica no tamanho original", () => {
    expect(fitScale(2172, 1048)).toBeCloseTo(2048 / 2172);
    expect(fitScale(1107, 540)).toBe(1);
    expect(fitScale(0, 0)).toBe(1);
  });
});

describe("useTrimmedLogo", () => {
  it("sem origem devolve undefined; recorte pendente devolve null", () => {
    expect(renderHook(() => useTrimmedLogo(undefined)).result.current).toBeUndefined();
    // O jsdom não carrega imagens: o recorte fica pendente.
    expect(renderHook(() => useTrimmedLogo("asset://pendente.png")).result.current).toBeNull();
  });
});

describe("limite dos recortes guardados", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("passando de MAX_LOGOS sai o usado há mais tempo, com o blob liberado, e ele é recortado de novo", async () => {
    // Imagem que carrega na hora e um canvas com um pixel visível: há margem a recortar.
    vi.stubGlobal(
      "Image",
      class {
        naturalWidth = 4;
        naturalHeight = 4;
        onload?: () => void;
        set src(_: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: () => {},
      getImageData: () => ({ data: rgba(4, 4, [[1, 1]]) }),
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob()));
    let n = 0;
    const revoke = vi.fn();
    vi.stubGlobal("URL", Object.assign(class extends URL {}, {
      createObjectURL: () => `blob:${n++}`,
      revokeObjectURL: revoke,
    }));

    const load = async (src: string) => {
      const hook = renderHook(() => useTrimmedLogo(src));
      // Uma volta do laço basta para os microtasks do recorte (o `waitFor` esperaria 50 ms por logo).
      await act(() => new Promise<void>((done) => setTimeout(done)));
      expect(hook.result.current).not.toBeNull();
      const out = hook.result.current;
      hook.unmount();
      return out;
    };
    const first = await load("asset://0.png");
    const second = await load("asset://1.png");
    for (let i = 2; i < MAX_LOGOS; i++) await load(`asset://${i}.png`);
    expect(revoke).not.toHaveBeenCalled();
    // Rever o primeiro o põe no fim da fila: quem sai é o segundo.
    expect(await load("asset://0.png")).toBe(first);
    await load("asset://novo.png");
    expect(revoke.mock.calls).toEqual([[second]]);
    expect(await load("asset://1.png")).not.toBe(second);
  });
});
