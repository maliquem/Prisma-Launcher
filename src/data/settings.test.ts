import { describe, expect, it } from "vitest";
import { parseTheme, THEME_KEY } from "./settings";

describe("tema", () => {
  it("usa a chave ui.theme", () => {
    expect(THEME_KEY).toBe("ui.theme");
  });
  it("valores válidos passam; ausente ou inválido cai em system", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("system")).toBe("system");
    expect(parseTheme("")).toBe("system");
    expect(parseTheme(null)).toBe("system");
    expect(parseTheme("roxo")).toBe("system");
  });
});
