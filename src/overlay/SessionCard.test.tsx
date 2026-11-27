import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import type { SessionRow } from "../data/types";

let rows: SessionRow[];
let settings: Record<string, string>;
vi.mock("../data/api", () => ({
  sessionsList: vi.fn(async () => rows),
  getSetting: vi.fn(async (k: string) => settings[k] ?? null),
}));

import { setLang } from "../data/i18n";
import { SessionCard } from "./HomePanel";

beforeAll(() => {
  process.env.TZ = "America/Sao_Paulo";
});

// Começou 20:14; agora 22:00 (6360 s de relógio).
const start = new Date(2026, 10, 27, 20, 14).getTime() / 1000;
const now = (start + 6360) * 1000;
const row = (afk: [number, number | null][], afkSecs: number): SessionRow => ({
  id: 1, gameId: 7, startedAt: start, endedAt: null, seconds: 0, afkSecs, note: null, manual: false, afk,
});

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={qc}>
      <SessionCard gameId={7} sessionStart={start} now={now} />
    </QueryClientProvider>,
  );
  return container.querySelector(".ov-sess") as HTMLElement;
}

beforeEach(() => {
  setLang("pt-BR");
  settings = {};
});

describe("cartão Sessão do overlay", () => {
  test("jogando: desconta o ausente já fechado e diz quanto ficou de fora", async () => {
    rows = [row([[start + 600, start + 1680]], 1080)];
    const el = mount();
    expect(await screen.findByText("18 min ausente, fora do contador")).toBeTruthy();
    expect(screen.getByText("Jogando")).toBeTruthy();
    expect(el.querySelector(".ov-big")?.textContent).toBe("1:28:00");
    expect(screen.getByText(/^Começou .* às 20:14$/)).toBeTruthy();
  });

  test("AFK agora: selo com o tempo ausente e contador parado", async () => {
    rows = [row([[start + 5640, null]], 0)];
    const el = mount();
    expect(await screen.findByText("AFK há 12 min")).toBeTruthy();
    expect(el.dataset.st).toBe("afk");
    expect(el.querySelector(".ov-big")?.textContent).toBe("1:34:00");
  });

  test("À parte: o contador corre com o ausente dentro", async () => {
    settings = { "sessions.afk_mode": "apart" };
    rows = [row([[start + 600, start + 1680]], 1080)];
    const el = mount();
    expect(await screen.findByText("18 min ausente, dentro do contador")).toBeTruthy();
    expect(el.querySelector(".ov-big")?.textContent).toBe("1:46:00");
  });

  test("AFK desligado: sem selo e sem linha de ausente", async () => {
    settings = { "sessions.afk": "off" };
    rows = [row([[start + 600, start + 1680]], 1080)];
    const el = mount();
    await waitFor(() => expect(el.querySelector(".ov-sst")).toBeNull());
    expect(el.querySelector(".ov-afkt")).toBeNull();
    expect(screen.getByText(/^Começou/)).toBeTruthy();
  });
});
