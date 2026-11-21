import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { setLang, t } from "../data/i18n";
import { BandMeta, BandStats, lastSessionText } from "./Band";

beforeEach(() => setLang("pt-BR"));

describe("BandStats", () => {
  it("sem conquistas, só o tempo total", () => {
    render(<BandStats playtimeSecs={7200} />);
    expect(screen.getByText("TEMPO TOTAL")).toBeInTheDocument();
    expect(screen.queryByText("CONQUISTAS")).toBeNull();
    render(<BandStats playtimeSecs={0} achievements={{ unlocked: 0, total: 0 }} />);
    expect(screen.queryByText("CONQUISTAS")).toBeNull();
  });

  it("mostra desbloqueadas de total e a estrela só com 100%", () => {
    const { container, rerender } = render(<BandStats playtimeSecs={60} achievements={{ unlocked: 3, total: 10 }} />);
    expect(screen.getByRole("group", { name: "Conquistas: 3 de 10" })).toBeInTheDocument();
    expect(container.querySelector(".ach-star")).toBeNull();
    rerender(<BandStats playtimeSecs={60} achievements={{ unlocked: 10, total: 10 }} />);
    expect(container.querySelector(".ach-star")).not.toBeNull();
  });
});

describe("BandMeta", () => {
  it("o ponto marca o jogo instalado e a última sessão vem inteira", () => {
    const { container } = render(<BandMeta facts="2000 · Capcom" last="ÚLTIMA SESSÃO · hoje" installed />);
    expect(screen.getByText("2000 · Capcom")).toBeInTheDocument();
    expect(screen.getByText("ÚLTIMA SESSÃO · hoje")).toBeInTheDocument();
    expect(container.querySelector(".band-dot")).toHaveAttribute("data-installed", "true");
  });

  it("sem dados, não sobra o separador", () => {
    const { container } = render(<BandMeta facts="" last="x" installed={false} />);
    expect(container.querySelector(".band-sep")).toBeNull();
    expect(container.querySelector(".band-dot")).toHaveAttribute("data-installed", "false");
  });
});

describe("lastSessionText", () => {
  it("nunca jogou", () => {
    expect(lastSessionText(t, null)).toBe("ÚLTIMA SESSÃO · NUNCA");
  });

  it("com só o dia da última partida, não inventa duração", () => {
    const text = lastSessionText(t, Math.floor(Date.now() / 1000));
    expect(text).toMatch(/^ÚLTIMA SESSÃO · /);
    expect(text.split("·")).toHaveLength(2);
  });
});
