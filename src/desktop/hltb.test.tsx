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
import CampaignSection from "./game/CampaignSection";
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

describe("seção Campanha da página do jogo", () => {
  const section = (onOpenSettings = () => {}) => wrap(<CampaignSection game={game} onOpenSettings={onOpenSettings} />);

  it("ligado: três durações, a parte jogada e o link para o site", async () => {
    section();
    expect(await screen.findByText("HISTÓRIA + EXTRAS")).toBeTruthy();
    expect(screen.getByText("23H 35M")).toBeTruthy();
    expect(screen.getByText("COMPLETISTA")).toBeTruthy();
    expect(screen.getByText(/Você: 5H 00M · 21% da história/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Abrir no How Long to Beat" }));
    expect(api.openHltbPage).toHaveBeenCalledWith(62941);
  });

  it("jogo sem tempo jogado: não mostra a linha 'Você'", async () => {
    wrap(<CampaignSection game={{ ...game, playtimeSecs: 0 }} onOpenSettings={() => {}} />);
    await screen.findByText("COMPLETISTA");
    expect(screen.queryByText(/Você:/)).toBeNull();
  });

  it("desligado: explica, leva às Configurações e não consulta o site", async () => {
    status = { ...status, enabled: false };
    const open = vi.fn();
    section(open);
    expect(await screen.findByText("O How Long to Beat está desligado.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Abrir Configurações" }));
    expect(open).toHaveBeenCalled();
    expect(api.hltbGame).not.toHaveBeenCalled();
  });

  it("sem correspondência: avisa que o site não tem a duração", async () => {
    times = null;
    section();
    expect(await screen.findByText(/não tem a duração deste jogo/)).toBeTruthy();
  });

  it("busca com erro: mostra o erro (não 'sem duração') e Tentar de novo busca outra vez", async () => {
    vi.mocked(api.hltbGame).mockRejectedValueOnce({ code: "io" });
    section();
    expect(await screen.findByText(/Não deu para consultar o How Long to Beat/)).toBeTruthy();
    expect(screen.queryByText(/não tem a duração deste jogo/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("COMPLETISTA")).toBeTruthy();
  });

  it("site mudado: mantém a cópia guardada, apagada, com a data", async () => {
    status = { ...status, state: "site_changed" };
    const { container } = section();
    await screen.findByText(/Atualizado em/);
    expect(container.querySelector(".camp[data-stale]")).not.toBeNull();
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
