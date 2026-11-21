import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../data/i18n";
import type { GameDetail, HltbStatus, HltbTimes } from "../data/types";

let status: HltbStatus;
let times: HltbTimes | null;

vi.mock("../data/api", () => ({
  hltbStatus: vi.fn(async () => status),
  hltbGame: vi.fn(async () => times),
  hltbSetEnabled: vi.fn(async () => {}),
  hltbLogin: vi.fn(async () => {}),
  hltbLogout: vi.fn(async () => {}),
  hltbClear: vi.fn(async () => {}),
  hltbFlush: vi.fn(async () => status),
  backloggdStatus: vi.fn(async () => ({ enabled: false, signedIn: false, queued: 0, state: "ok" })),
  backloggdGame: vi.fn(async () => null),
  backloggdSetEnabled: vi.fn(async () => {}),
  backloggdLogin: vi.fn(async () => {}),
  backloggdLogout: vi.fn(async () => {}),
  backloggdClear: vi.fn(async () => {}),
  backloggdFlush: vi.fn(async () => ({ enabled: false, signedIn: false, queued: 0, state: "ok" })),
  backloggdMark: vi.fn(async () => {}),
  openBackloggdPage: vi.fn(async () => {}),
  openHltbPage: vi.fn(async () => {}),
  getAchievements: vi.fn(async () => ({ total: 0, unlocked: 0, items: [] })),
}));

import * as api from "../data/api";
import { ToastProvider } from "../ui/Toast";
import StatBlocks from "./game/StatBlocks";
import Hltb from "./settings/Hltb";

const game = { id: 7, playtimeSecs: 18_000, sessionCount: 3, addedAt: 0 } as GameDetail;
const hades: HltbTimes = { hltbId: 62941, name: "Hades", main: 84_950, plus: 175_340, full: 343_179, all: 160_295, fetchedAt: 1_700_000_000 };

function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  status = { enabled: true, user: null, queued: 0, state: "ok" };
  times = hades;
  for (const f of Object.values(api)) if (vi.isMockFunction(f)) f.mockClear();
});

describe("bloco HLTB nos números do jogo", () => {
  it("ligado: mostra a duração, a porcentagem e abre a página do jogo", async () => {
    wrap(<StatBlocks game={game} />);
    const btn = await screen.findByRole("button", { name: /Abrir no How Long to Beat/ });
    expect(btn.textContent).toContain("21% jogado");
    fireEvent.click(btn);
    expect(api.openHltbPage).toHaveBeenCalledWith(62941);
  });

  it("desligado: não aparece e não consulta o site", async () => {
    status = { ...status, enabled: false };
    wrap(<StatBlocks game={game} />);
    await waitFor(() => expect(api.hltbStatus).toHaveBeenCalled());
    expect(screen.queryByText("HISTÓRIA · HLTB")).toBeNull();
    expect(api.hltbGame).not.toHaveBeenCalled();
  });

  it("sem correspondência: o bloco some", async () => {
    times = null;
    wrap(<StatBlocks game={game} />);
    await waitFor(() => expect(api.hltbGame).toHaveBeenCalled());
    expect(screen.queryByText("HISTÓRIA · HLTB")).toBeNull();
  });

  it("site mudado: mostra a data da cópia guardada em vez da porcentagem", async () => {
    status = { ...status, state: "site_changed" };
    wrap(<StatBlocks game={game} />);
    const btn = await screen.findByRole("button", { name: /Abrir no How Long to Beat/ });
    expect(btn.textContent).toContain("Atualizado em");
    expect(btn.textContent).not.toContain("jogado");
  });
});

describe("Configurações › How Long to Beat", () => {
  it("desligado por padrão: só o interruptor e o aviso de risco", async () => {
    status = { ...status, enabled: false };
    wrap(<Hltb />);
    expect(await screen.findByText(/não tem API oficial/)).toBeTruthy();
    expect(screen.queryByTestId("hltb-account")).toBeNull();
  });

  it("ligar chama hltbSetEnabled(true)", async () => {
    status = { ...status, enabled: false };
    wrap(<Hltb />);
    fireEvent.click(await screen.findByRole("checkbox"));
    await waitFor(() => expect(api.hltbSetEnabled).toHaveBeenCalledWith(true));
  });

  it("sem conta oferece Entrar; com conta mostra o nome e oferece Sair", async () => {
    wrap(<Hltb />);
    fireEvent.click(await screen.findByRole("button", { name: "Entrar" }));
    expect(api.hltbLogin).toHaveBeenCalled();
  });

  it("com conta: mostra o nome e Sair chama hltbLogout", async () => {
    status = { ...status, user: "maria", queued: 2 };
    wrap(<Hltb />);
    expect((await screen.findByTestId("hltb-account")).textContent).toContain("maria");
    expect(screen.getByTestId("hltb-state").textContent).toContain("2");
    fireEvent.click(screen.getByRole("button", { name: "Sair" }));
    expect(api.hltbLogout).toHaveBeenCalled();
  });

  it("sessão vencida com conta: oferece Entrar de novo, e Sair continua", async () => {
    status = { ...status, user: "maria", state: "sign_in" };
    wrap(<Hltb />);
    fireEvent.click(await screen.findByRole("button", { name: "Entrar" }));
    expect(api.hltbLogin).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Sair" })).toBeTruthy();
  });

  it("site mudado: avisa e oferece Tentar de novo", async () => {
    status = { ...status, user: "maria", state: "site_changed" };
    wrap(<Hltb />);
    fireEvent.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(api.hltbFlush).toHaveBeenCalledWith(true);
  });
});
