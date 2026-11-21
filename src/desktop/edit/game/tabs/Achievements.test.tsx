import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RaGameView, RaMatch } from "../../../../data/types";
import { setLang, t } from "../../../../data/i18n";

const sonic: RaGameView = { id: 7, title: "Sonic", iconUrl: null, achievements: 12, points: 300 };

vi.mock("../../../../data/api", () => ({
  raSearch: vi.fn(async () => [sonic]),
  raSetGame: vi.fn(async () => {}),
}));

import * as api from "../../../../data/api";
import Achievements from "./Achievements";

function show(match: RaMatch) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Achievements id={5} match={match} onError={() => {}} />
    </QueryClientProvider>,
  );
}

const matched: RaMatch = { state: "matched", console: "PlayStation", method: "title", game: sonic, candidates: [sonic] };

beforeEach(() => {
  setLang("pt-BR");
  vi.clearAllMocks();
});

describe("aba Conquistas da edição", () => {
  it("Automático está marcado quando o título achou o jogo", () => {
    show(matched);
    expect(screen.getByRole("radio", { name: t("ra.mode.auto") }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Sonic")).toBeTruthy();
  });

  it("Sem conquistas grava 0 e Automático volta para null", async () => {
    show(matched);
    fireEvent.click(screen.getByRole("radio", { name: t("ra.mode.off") }));
    await waitFor(() => expect(api.raSetGame).toHaveBeenCalledWith(5, 0));
    fireEvent.click(screen.getByRole("radio", { name: t("ra.mode.auto") }));
    await waitFor(() => expect(api.raSetGame).toHaveBeenLastCalledWith(5, null));
  });

  it("Escolher outro abre o seletor e grava o jogo escolhido", async () => {
    show({ ...matched, method: "manual" });
    expect(screen.getByRole("radio", { name: t("ra.mode.pick") }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: t("ra.mode.pick") }));
    fireEvent.click(await screen.findByRole("button", { name: /Sonic/ }));
    await waitFor(() => expect(api.raSetGame).toHaveBeenCalledWith(5, 7));
  });
});
