import { beforeAll, describe, expect, it } from "vitest";
import {
  afkSecs,
  allFileName,
  buckets,
  chartColumns,
  formatDuration,
  gameFileName,
  heatmap,
  inRange,
  localTime,
  periodFileName,
  periodRange,
  played,
  ranking,
  records,
  segments,
  sessionYears,
  streak,
  toCsv,
  totals,
  weekGoal,
  yearReview,
} from "./sessions";
import type { SessionRow } from "./types";

beforeAll(() => {
  process.env.TZ = "America/Sao_Paulo";
});

const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime() / 1000;
let nextId = 1;
function sess(startedAt: number, endedAt: number | null, o: Partial<SessionRow> = {}): SessionRow {
  const afk = o.afk ?? [];
  return {
    id: nextId++,
    gameId: 1,
    startedAt,
    endedAt,
    seconds: endedAt === null ? 0 : endedAt - startedAt,
    afkSecs: afk.reduce((sum, [a, b]) => sum + (b === null ? 0 : b - a), 0),
    note: null,
    manual: false,
    afk,
    ...o,
  };
}

// Sexta, 27/11/2026, 15:00.
const now = () => at(2026, 11, 27, 15);

describe("períodos e colunas", () => {
  const cols = (...a: Parameters<typeof periodRange>) => buckets(a[0], periodRange(...a));

  it("semana e mês em dias, terminando hoje", () => {
    const week = cols("week", now());
    expect(week).toHaveLength(7);
    expect(week[6]).toEqual({ unit: "day", from: at(2026, 11, 27), to: at(2026, 11, 28) });
    expect(cols("month", now())).toHaveLength(30);
  });

  it("3 e 6 meses em semanas de 7 dias", () => {
    const r = cols("3m", now());
    expect(r).toHaveLength(13);
    expect(r[12]).toEqual({ unit: "week", from: at(2026, 11, 21), to: at(2026, 11, 28) });
    expect(cols("6m", now())).toHaveLength(26);
  });

  it("1 ano em meses, o primeiro parcial", () => {
    const r = cols("year", now());
    expect(r.every((c) => c.unit === "month")).toBe(true);
    expect(r[0].from).toBe(at(2025, 11, 28));
    expect(r[1].from).toBe(at(2025, 12, 1));
    expect(r[r.length - 1].to).toBe(at(2026, 11, 28));
  });

  it("tudo em meses, e em anos passando de 36 meses", () => {
    expect(cols("all", now(), at(2025, 1, 10, 20))).toHaveLength(23);
    const old = cols("all", now(), at(2022, 3, 1));
    expect(old.map((c) => c.unit)).toEqual(["year", "year", "year", "year", "year"]);
    expect(cols("all", now(), null)).toHaveLength(1);
  });

  it("personalizado escolhe a coluna pelo tamanho", () => {
    const unit = (from: string, to: string) => cols("custom", now(), null, { from, to })[0].unit;
    expect(unit("2026-10-28", "2026-11-27")).toBe("day");
    expect(unit("2026-10-27", "2026-11-27")).toBe("week");
    expect(unit("2026-05-01", "2026-11-27")).toBe("month");
    // Invertidas valem trocadas; pela metade cai no mês.
    expect(periodRange("custom", now(), null, { from: "2026-11-10", to: "2026-11-01" })).toEqual({
      from: at(2026, 11, 1),
      to: at(2026, 11, 11),
    });
    expect(periodRange("custom", now(), null, { from: "", to: "2026-11-01" })).toEqual(periodRange("month", now()));
  });

  it("data que não existe não vale", () => {
    expect(localTime("2026-02-30")).toBeNull();
    expect(localTime("2026-02-28", "23:10")).toBe(at(2026, 2, 28, 23, 10));
  });

  it("divide a sessão das 23h à 1h entre dois dias e desconta o ausente de cada um", () => {
    const s = sess(at(2026, 11, 25, 23), at(2026, 11, 26, 1), {
      afk: [[at(2026, 11, 25, 23, 30), at(2026, 11, 26, 0, 15)]],
    });
    const range = periodRange("week", now());
    const r = chartColumns([s], buckets("week", range), "discount", now());
    expect(r[4].total).toBe(1800);
    expect(r[5].total).toBe(2700);
    expect(chartColumns([s], buckets("week", range), "apart", now())[4].total).toBe(3600);
  });

  it("conta a sessão aberta até agora", () => {
    const r = chartColumns([sess(at(2026, 11, 27, 13), null)], buckets("week", periodRange("week", now())), "discount", now());
    expect(r[6].total).toBe(7200);
  });

  it("filtra pelo início", () => {
    const old = sess(at(2026, 10, 1, 10), at(2026, 10, 1, 11));
    const fresh = sess(at(2026, 11, 27, 1), at(2026, 11, 27, 2));
    expect(inRange([old, fresh], periodRange("week", now()))).toEqual([fresh]);
  });
});

describe("ausente", () => {
  const s = sess(at(2026, 11, 27, 10), at(2026, 11, 27, 12), {
    afk: [[at(2026, 11, 27, 10, 30), at(2026, 11, 27, 10, 49)]],
  });

  it("desconta só no modo descontar", () => {
    expect(played(s, "discount", now())).toBe(7200 - 19 * 60);
    expect(played(s, "apart", now())).toBe(7200);
  });

  it("soma o trecho ainda aberto", () => {
    const open = sess(at(2026, 11, 27, 14), null, { afk: [[at(2026, 11, 27, 14, 50), null]] });
    expect(afkSecs(open, now())).toBe(600);
    expect(segments(open, now()).map((g) => g.afk)).toEqual([false, true]);
  });

  it("parte a sessão em trechos sem buracos", () => {
    expect(segments(s, now())).toEqual([
      { from: s.startedAt, to: s.afk[0][0], afk: false },
      { from: s.afk[0][0], to: s.afk[0][1], afk: true },
      { from: s.afk[0][1], to: s.endedAt, afk: false },
    ]);
  });
});

describe("resumos", () => {
  const list = [
    sess(at(2026, 11, 25, 20), at(2026, 11, 25, 22)),
    sess(at(2026, 11, 26, 20), at(2026, 11, 26, 21), { gameId: 2 }),
    sess(at(2026, 11, 27, 9), at(2026, 11, 27, 10)),
    sess(at(2026, 11, 27, 11), at(2026, 11, 27, 11, 30)),
    // Antes: um trecho de 4 dias.
    ...[1, 2, 3, 4].map((d) => sess(at(2026, 8, d, 21), at(2026, 8, d, 21, 30), { gameId: 3 })),
  ];

  it("totais e ranking", () => {
    const t = totals(list.slice(0, 4), "discount", now());
    expect(t).toEqual({ played: 16200, count: 4, average: 4050, days: 3, afk: 0 });
    expect(ranking(list, "discount", now()).map((r) => r.gameId)).toEqual([1, 3, 2]);
  });

  it("sequência atual e recorde", () => {
    expect(streak(list, now())).toEqual({
      current: 3,
      record: 4,
      recordFrom: at(2026, 8, 1),
      recordTo: at(2026, 8, 4),
    });
    // Ontem ainda segura a sequência; anteontem não.
    expect(streak(list.slice(0, 2), now()).current).toBe(2);
    expect(streak(list.slice(0, 1), now()).current).toBe(0);
  });

  it("recordes", () => {
    const r = records(list, "discount", now());
    expect(r.longest?.secs).toBe(7200);
    expect(r.bestDay).toEqual({ from: at(2026, 11, 25), secs: 7200 });
    expect(r.bestMonth?.from).toBe(at(2026, 11, 1));
    expect(records([], "discount", now())).toEqual({ longest: null, bestDay: null, bestMonth: null });
  });

  it("mapa de calor por dia da semana e hora, em minutos", () => {
    const m = heatmap([sess(at(2026, 11, 23, 9, 30), at(2026, 11, 23, 11))], "discount", now());
    expect(m[0][9]).toBe(30);
    expect(m[0][10]).toBe(60);
    expect(m.flat().reduce((a, b) => a + b)).toBe(90);
  });

  it("meta da semana começa na segunda", () => {
    const lastWeek = sess(at(2026, 11, 22, 23), at(2026, 11, 23, 1));
    const g = weekGoal([...list, lastWeek], "discount", now(), 36000);
    expect(g?.played).toBe(16200 + 3600);
    expect(g?.left).toBe(36000 - 19800);
    expect(weekGoal(list, "discount", now(), 0)).toBeNull();
  });

  it("retrospectiva do ano", () => {
    const all = [...list, sess(at(2025, 5, 5, 10), at(2025, 5, 5, 11))];
    expect(sessionYears(all)).toEqual([2026, 2025]);
    const y = yearReview(all, 2026, "discount", now());
    expect(y.count).toBe(8);
    expect(y.games).toHaveLength(3);
    // O jogo 1 já tinha sessão em 2025.
    expect(y.newGames).toBe(2);
    expect(y.topMonth).toBe(at(2026, 11, 1));
    expect(y.topHour).toBe(21);
    expect(yearReview([], 2026, "discount", now()).topHour).toBeNull();
  });
});

describe("CSV", () => {
  const rows = [
    sess(at(2026, 11, 27, 11), null, { gameId: 2 }),
    sess(at(2026, 11, 26, 20), at(2026, 11, 26, 21, 30), {
      note: 'chefe; "fácil"',
      manual: true,
      afk: [[at(2026, 11, 26, 20), at(2026, 11, 26, 20, 10)]],
    }),
  ];
  const games = new Map([
    [1, { name: "=Hades", platforms: ["PC"] }],
    [2, { name: "Breath of Fire IV", platforms: ["PS1", "PC"] }],
  ]);

  it("com BOM, ponto e vírgula, aspas e ordem de data", () => {
    const csv = toCsv(rows, games, "pt-BR", "discount", now());
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1).split("\r\n")).toEqual([
      "jogo;plataforma;data;inicio;fim;duracao_min;ausente_min;jogado_min;manual;nota",
      `'=Hades;PC;2026-11-26;20:00;21:30;90;10;80;sim;"chefe; ""fácil"""`,
      "Breath of Fire IV;PS1, PC;2026-11-27;11:00;;240;0;240;não;",
      "",
    ]);
  });

  it("em inglês e com o ausente à parte", () => {
    const [header, row] = toCsv(rows, games, "en", "apart", now()).slice(1).split("\r\n");
    expect(header).toBe("game;platform;date;start;end;duration_min;afk_min;played_min;manual;note");
    expect(row).toContain(";90;10;90;yes;");
  });

  it("nomes de arquivo", () => {
    expect(gameFileName("Pokémon: Edição Ouro", "pt-BR")).toBe("pokemon-edicao-ouro-sessoes.csv");
    expect(periodFileName("3m", periodRange("3m", now()), "pt-BR")).toBe("sessoes-3-meses.csv");
    const custom = periodRange("custom", now(), null, { from: "2026-01-01", to: "2026-01-31" });
    expect(periodFileName("custom", custom, "en")).toBe("sessions-2026-01-01-to-2026-01-31.csv");
    expect(allFileName(now(), "pt-BR")).toBe("sessoes-prisma-2026-11-27.csv");
  });

  it("duração por extenso curto", () => {
    expect([formatDuration(2700), formatDuration(7200), formatDuration(7500)]).toEqual(["45 min", "2 h", "2 h 05"]);
  });
});
