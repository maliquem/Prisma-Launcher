import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameDetail, GameSummary } from "../../../../data/types";
import { setLang, t } from "../../../../data/i18n";

let detail: GameDetail;
const others = [
  { id: 5, name: "Hades", source: "steam", installed: true },
  { id: 11, name: "Hades II", source: "epic", installed: false },
  { id: 12, name: "Celeste", source: "gog", installed: true },
] as GameSummary[];

vi.mock("../../../../data/api", () => ({
  getGame: vi.fn(async () => detail),
  listGames: vi.fn(async () => others),
  setStoreOff: vi.fn(async () => {}),
  setDefaultStore: vi.fn(async () => {}),
  separateGame: vi.fn(async () => {}),
  joinGames: vi.fn(async () => {}),
}));

import * as api from "../../../../data/api";
import Stores from "./Stores";

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Stores id={5} onError={() => {}} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  vi.clearAllMocks();
  detail = {
    id: 5,
    name: "Hades",
    source: "steam",
    installed: true,
    storeDefault: null,
    stores: [
      { id: 5, source: "steam", installed: true, off: false },
      { id: 9, source: "gog", installed: false, off: false },
    ],
  } as unknown as GameDetail;
});

describe("aba Lojas da edição", () => {
  it("desligar uma loja, escolher a padrão e separar valem na hora", async () => {
    show();
    const gog = await screen.findByRole("checkbox", { name: "GOG" });
    fireEvent.click(gog);
    await waitFor(() => expect(api.setStoreOff).toHaveBeenCalledWith(9, true));

    expect(screen.getByRole("radio", { name: t("gameEdit.stores.ask") }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Steam" }));
    await waitFor(() => expect(api.setDefaultStore).toHaveBeenCalledWith(5, 5));

    fireEvent.click(screen.getByRole("button", { name: t("gameEdit.stores.separate", { store: "GOG" }) }));
    await waitFor(() => expect(api.separateGame).toHaveBeenCalledWith(9));
  });

  it("a última loja ligada não desliga", async () => {
    detail = { ...detail, stores: [detail.stores![0], { ...detail.stores![1], off: true }] };
    show();
    const steam = await screen.findByRole("checkbox", { name: "Steam" });
    expect((steam as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(t("gameEdit.stores.lastOn"))).toBeTruthy();
  });

  it("Juntar busca pelo nome, deixa o próprio jogo de fora e junta o escolhido", async () => {
    show();
    await screen.findByRole("checkbox", { name: "GOG" });
    fireEvent.change(screen.getByLabelText(t("gameEdit.stores.join")), { target: { value: "hades" } });
    await screen.findByText("Hades II");
    expect(screen.getAllByRole("button", { name: t("gameEdit.stores.joinButton") })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: t("gameEdit.stores.joinButton") }));
    await waitFor(() => expect(api.joinGames).toHaveBeenCalledWith(5, 11));
  });
});
