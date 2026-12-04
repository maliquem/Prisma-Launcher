import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { GEM_PALETTES, MONO, RAINBOW } from "../ui/gem";
import { contrast } from "./color";
import {
  DARK_NEUTRALS,
  GameColorScope,
  LIGHT_NEUTRALS,
  PRESETS,
  paletteId,
  resolveTheme,
} from "./theme";

vi.mock("./queries", () => ({
  useSetting: (_key: string, fallback: string) => ({ value: fallback, isPending: false }),
}));

const ROLE_VARS = [
  "--bg",
  "--surface",
  "--surface-2",
  "--line",
  "--text",
  "--text-2",
  "--text-dim",
  "--primary",
  "--on-primary",
  "--secondary",
  "--on-secondary",
  "--tertiary",
  "--on-tertiary",
];

describe("resolveTheme", () => {
  it("devolve todas as variáveis", () => {
    const v = resolveTheme({}, true);
    for (const k of ROLE_VARS) expect(v[k]).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("texto apagado a 4,5:1 e borda de campo a 3:1, no escuro, no claro e com tom", () => {
    for (const dark of [true, false])
      for (const tone of ["neutral", "warm", "cool"]) {
        const v = resolveTheme({ "ui.neutral_tone": tone }, dark);
        expect(contrast(v["--text-dim"], v["--surface-2"])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(v["--line-field"], v["--bg"])).toBeGreaterThanOrEqual(3);
      }
  });

  it("valores inválidos caem no padrão", () => {
    const padrao = resolveTheme({}, true);
    const ruim = resolveTheme(
      {
        "ui.theme": "roxo",
        "ui.palette": "nada",
        "ui.primary": "azul",
        "ui.neutral_tone": "morno",
      },
      true,
    );
    expect(ruim).toEqual(padrao);
    const custom = resolveTheme({ "ui.palette": "custom", "ui.primary": "x", "ui.secondary": "" }, true);
    expect(custom["--primary"]).toBe(padrao["--primary"]);
    expect(custom["--secondary"]).toBe(padrao["--secondary"]);
  });

  it("ui.theme = system segue systemDark; claro e escuro ignoram", () => {
    expect(resolveTheme({ "ui.theme": "system" }, true)["--bg"]).toBe(DARK_NEUTRALS.bg);
    expect(resolveTheme({ "ui.theme": "system" }, false)["--bg"]).toBe(LIGHT_NEUTRALS.bg);
    expect(resolveTheme({ "ui.theme": "light" }, true)["--bg"]).toBe(LIGHT_NEUTRALS.bg);
    expect(resolveTheme({ "ui.theme": "dark" }, false)["--bg"]).toBe(DARK_NEUTRALS.bg);
  });

  it("o padrão no escuro usa as cores da spec; no claro todas passam em 3:1", () => {
    const d = resolveTheme({ "ui.theme": "dark" }, false);
    expect([d["--primary"], d["--secondary"], d["--tertiary"]]).toEqual(["#ff5a1f", "#2fb8a6", "#f2c14e"]);
    const l = resolveTheme({ "ui.theme": "light" }, true);
    for (const r of ["--primary", "--secondary", "--tertiary"]) {
      expect(contrast(l[r], l["--bg"])).toBeGreaterThanOrEqual(3);
    }
  });

  it("paleta personalizada usa as três cores do usuário", () => {
    const v = resolveTheme(
      { "ui.theme": "dark", "ui.palette": "custom", "ui.primary": "#84cc16", "ui.secondary": "#38bdf8", "ui.tertiary": "#f472b6" },
      false,
    );
    expect(v["--primary"]).toBe("#84cc16");
    expect(v["--on-primary"]).toBe("#000000");
  });

  it("paleta do jogo com 2 cores usa a terciária do usuário; com 3, as três do jogo", () => {
    const s = { "ui.theme": "dark", "ui.palette": "custom", "ui.tertiary": "#f472b6" };
    const two = resolveTheme(s, false, ["#3d8bff", "#e0527a"]);
    expect(two["--primary"]).toBe("#3d8bff");
    expect(two["--secondary"]).toBe("#e0527a");
    expect(two["--tertiary"]).toBe("#f472b6");
    const three = resolveTheme(s, false, ["#3d8bff", "#e0527a", "#c9a227"]);
    expect(three["--tertiary"]).toBe("#c9a227");
  });

  it("paleta do jogo com 1 cor: ela é a primária, secundária e terciária vêm do usuário", () => {
    const s = { "ui.theme": "dark", "ui.palette": "custom", "ui.secondary": "#38bdf8", "ui.tertiary": "#f472b6" };
    const one = resolveTheme(s, false, ["#d4a640"]);
    expect(one["--primary"]).toBe("#d4a640");
    expect(one["--secondary"]).toBe("#38bdf8");
    expect(one["--tertiary"]).toBe("#f472b6");
  });

  it("paleta do jogo vazia ou com mais de 3 cores é ignorada", () => {
    const s = { "ui.theme": "dark", "ui.palette": "custom", "ui.primary": "#84cc16" };
    expect(resolveTheme(s, false, [])["--primary"]).toBe("#84cc16");
    expect(resolveTheme(s, false, ["#111111", "#222222", "#333333", "#444444"])["--primary"]).toBe("#84cc16");
  });

  it("neutros da spec 5", () => {
    expect(DARK_NEUTRALS).toEqual({
      bg: "#0c131b",
      surface: "#121b25",
      surface2: "#16202b",
      line: "#1c2733",
      text: "#e6eaf0",
      text2: "#aeb8c5",
      textDim: "#748194",
    });
    expect(LIGHT_NEUTRALS).toEqual({
      bg: "#f1f3f6",
      surface: "#ffffff",
      surface2: "#e6eaf0",
      line: "#d5dbe3",
      text: "#0f1720",
      text2: "#3d4856",
      textDim: "#66717f",
    });
    expect(resolveTheme({ "ui.theme": "dark", "ui.neutral_tone": "neutral" }, false)["--text-2"]).toBe("#aeb8c5");
  });

  it("tom dos neutros muda só os neutros", () => {
    const n = resolveTheme({ "ui.theme": "dark" }, false);
    const w = resolveTheme({ "ui.theme": "dark", "ui.neutral_tone": "warm" }, false);
    expect(w["--bg"]).not.toBe(n["--bg"]);
    expect(w["--primary"]).toBe(n["--primary"]);
  });
});

describe("PRESETS", () => {
  it("tem a Prisma (padrão da spec) e as seis cores da Gema", () => {
    expect(PRESETS.map((p) => p.id)).toEqual(["prisma", "vermelho", "laranja", "amarelo", "verde", "azul", "roxo"]);
    expect(PRESETS[0]).toMatchObject({ primary: "#ff5a1f", secondary: "#2fb8a6", tertiary: "#f2c14e" });
  });

  it("cada paleta resolve sem ajuste nos dois modos, exceto o padrão no claro (ajustado a 3:1)", () => {
    for (const p of PRESETS) {
      for (const theme of ["dark", "light"]) {
        const v = resolveTheme({ "ui.theme": theme, "ui.palette": p.id }, false);
        for (const role of ["primary", "secondary", "tertiary"] as const) {
          const out = v[`--${role}`];
          expect(contrast(out, v["--bg"])).toBeGreaterThanOrEqual(3);
          if (p !== PRESETS[0] || theme === "dark") expect(out).toBe(p[role]);
        }
      }
    }
  });
});

describe("paletteId", () => {
  it("as paletas antigas viram a cor da Gema e o desconhecido vira a padrão", () => {
    expect(paletteId("violeta")).toBe("roxo");
    expect(paletteId("lagoa")).toBe("azul");
    expect(paletteId("floresta")).toBe("verde");
    expect(paletteId("custom")).toBe("custom");
    expect(paletteId("azul")).toBe("azul");
    expect(paletteId("nada")).toBe("prisma");
    expect(paletteId(null)).toBe("prisma");
    expect(resolveTheme({ "ui.palette": "lagoa" }, true)["--primary"]).toBe("#0e84b7");
  });
});

describe("AFK no claro (misturas de tokens.css)", () => {
  // color-mix(in srgb) é a média por canal.
  const mix = (a: string, b: string, pct: number) =>
    "#" +
    [1, 3, 5]
      .map((i) => {
        const [x, y] = [a, b].map((c) => parseInt(c.slice(i, i + 2), 16));
        return Math.round((x * pct + y * (100 - pct)) / 100).toString(16).padStart(2, "0");
      })
      .join("");
  const css = readFileSync("src/ui/tokens.css", "utf8");
  const values = (name: string) => [...css.matchAll(new RegExp(`${name}: ([^;]+);`, "g"))].map((m) => m[1]);

  it("faixa cheia a 3:1 e texto a 4,5:1 até sobre --surface-2", () => {
    // [escuro, claro escolhido, claro do sistema]: os dois claros andam juntos.
    for (const name of ["--afk-ground", "--afk-strong", "--afk-weak", "--afk-ink"]) {
      expect(values(name)[1]).toBe(values(name)[2]);
    }
    expect(values("--afk-ground")[1]).toBe("var(--text)");
    const strong = parseFloat(values("--afk-strong")[1]);
    const ink = parseFloat(values("--afk-ink")[1]);
    for (const p of PRESETS) {
      for (const tone of ["neutral", "warm", "cool"]) {
        const v = resolveTheme({ "ui.theme": "light", "ui.palette": p.id, "ui.neutral_tone": tone }, false);
        const under = v["--surface-2"];
        expect(contrast(mix(v["--tertiary"], v["--text"], strong), under)).toBeGreaterThanOrEqual(3);
        expect(contrast(mix(v["--tertiary"], v["--text"], ink), under)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("define variáveis --gem-* arco-íris para prisma/personalizada e monocromáticas para as 6 cores", () => {
    for (const palette of ["prisma", "custom"]) {
      const v = resolveTheme({ "ui.palette": palette }, true);
      expect(v["--gem-back"]).toBe(RAINBOW[4]);
      for (let i = 0; i < 6; i++) expect(v[`--gem-${i}`]).toBe(RAINBOW[i]);
    }
    GEM_PALETTES.forEach((p, k) => {
      const v = resolveTheme({ "ui.palette": p }, true);
      expect(v["--gem-back"]).toBe(MONO[k][3]);
      for (let i = 0; i < 6; i++) expect(v[`--gem-${i}`]).toBe(MONO[k][i]);
    });
    const leg = resolveTheme({ "ui.palette": "floresta" }, true);
    const verde = GEM_PALETTES.indexOf("verde");
    expect(leg["--gem-back"]).toBe(MONO[verde][3]);
    expect(leg["--gem-0"]).toBe(MONO[verde][0]);
  });
});

describe("GameColorScope", () => {
  it("aplica as variáveis só dentro do escopo", () => {
    render(
      <>
        <div data-testid="fora">fora</div>
        <GameColorScope palette={["#3d8bff", "#e0527a", "#c9a227"]}>
          <span data-testid="dentro">dentro</span>
        </GameColorScope>
      </>,
    );
    const scope = screen.getByTestId("dentro").parentElement as HTMLElement;
    expect(scope.style.getPropertyValue("--primary")).not.toBe("");
    expect(scope.style.getPropertyValue("--on-primary")).not.toBe("");
    expect(screen.getByTestId("fora").style.getPropertyValue("--primary")).toBe("");
  });

  it("com uma cor só, também aplica", () => {
    render(
      <GameColorScope palette={["#d4a640"]}>
        <span data-testid="um" />
      </GameColorScope>,
    );
    const scope = screen.getByTestId("um").parentElement as HTMLElement;
    expect(scope.dataset.gameColor).toBe("on");
    expect(scope.style.getPropertyValue("--primary")).not.toBe("");
  });

  it("sem paleta não mexe nas variáveis", () => {
    render(
      <GameColorScope palette={null}>
        <span data-testid="x" />
      </GameColorScope>,
    );
    expect((screen.getByTestId("x").parentElement as HTMLElement).style.getPropertyValue("--primary")).toBe("");
  });
});
