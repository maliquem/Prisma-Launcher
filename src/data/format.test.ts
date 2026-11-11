import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatCount, formatPlaytime, formatRelativeDay } from "./format";
import { setLang } from "./i18n";

describe("formatPlaytime", () => {
  it.each([
    [0, "0M"],
    [59, "0M"],
    [45 * 60, "45M"],
    [3600, "1H 00M"],
    [45296, "12H 34M"],
    [3600 * 12 + 4 * 60, "12H 04M"],
  ])("%i s -> %s", (secs, out) => {
    expect(formatPlaytime(secs)).toBe(out);
  });
});

describe("formatRelativeDay", () => {
  const at = (y: number, m: number, d: number, h = 12) =>
    Math.floor(new Date(y, m - 1, d, h).getTime() / 1000);
  const now = at(2026, 11, 11, 15);

  beforeEach(() => setLang("pt-BR"));
  afterEach(() => setLang("en"));

  it("hoje, ontem e há N dias", () => {
    expect(formatRelativeDay(at(2026, 11, 11, 0), now)).toBe("hoje");
    expect(formatRelativeDay(at(2026, 11, 10, 23), now)).toBe("ontem");
    expect(formatRelativeDay(at(2026, 11, 8), now)).toBe("há 3 dias");
  });

  it("a partir de 7 dias mostra a data", () => {
    expect(formatRelativeDay(at(2026, 10, 1), now)).toBe("01/10/2026");
  });

  it("segue o idioma", () => {
    setLang("en");
    expect(formatRelativeDay(at(2026, 11, 8), now)).toBe("3 days ago");
  });
});

describe("formatCount", () => {
  it("agrupa o milhar com espaço fino", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(999)).toBe("999");
    expect(formatCount(1284)).toBe("1 284");
    expect(formatCount(1234567)).toBe("1 234 567");
  });
});
