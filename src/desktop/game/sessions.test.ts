import { describe, expect, it } from "vitest";
import { last30Days } from "./sessions";

const at = (y: number, mo: number, d: number, h = 0, mi = 0) =>
  new Date(y, mo - 1, d, h, mi).getTime() / 1000;

const sess = (startedAt: number, endedAt: number | null, id = 1) => ({
  id,
  startedAt,
  endedAt,
  seconds: endedAt === null ? 0 : endedAt - startedAt,
});

describe("last30Days", () => {
  const now = at(2026, 6, 10, 15, 0);

  it("devolve 30 dias, com hoje por último", () => {
    const r = last30Days([sess(at(2026, 6, 10, 10), at(2026, 6, 10, 11))], now);
    expect(r).toHaveLength(30);
    expect(r[29]).toBe(3600);
    expect(r.slice(0, 29).every((x) => x === 0)).toBe(true);
  });

  it("divide a sessão das 23h às 1h entre dois dias", () => {
    const r = last30Days([sess(at(2026, 6, 8, 23), at(2026, 6, 9, 1))], now);
    expect(r[27]).toBe(3600);
    expect(r[28]).toBe(3600);
  });

  it("deixa de fora a sessão de 40 dias atrás", () => {
    const r = last30Days([sess(at(2026, 5, 1, 10), at(2026, 5, 1, 12))], now);
    expect(r.every((x) => x === 0)).toBe(true);
  });

  it("conta a sessão aberta até agora", () => {
    const r = last30Days([sess(at(2026, 6, 10, 13), null)], now);
    expect(r[29]).toBe(2 * 3600);
  });

  it("soma sessões do mesmo dia e corta o que começou antes da janela", () => {
    const r = last30Days(
      [
        sess(at(2026, 6, 10, 1), at(2026, 6, 10, 2), 1),
        sess(at(2026, 6, 10, 5), at(2026, 6, 10, 5, 30), 2),
        sess(at(2026, 5, 10, 22), at(2026, 5, 11, 2), 3),
      ],
      now,
    );
    expect(r[29]).toBe(3600 + 1800);
    // 11/05 é o dia 30 atrás da janela (índice 0 = 12/05): fica fora.
    expect(r[0]).toBe(0);
  });
});
