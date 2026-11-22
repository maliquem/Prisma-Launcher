import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AchievementView, Capture } from "../../data/types";
import { setLang, t } from "../../data/i18n";

let achievements: { total: number; unlocked: number; items: AchievementView[] };
let captures: Capture[];

vi.mock("../../data/api", () => ({
  getAchievements: vi.fn(async () => achievements),
  getCaptures: vi.fn(async () => captures),
  prepareCaptures: vi.fn(async () => {}),
  capturePreview: vi.fn(
    async (_id: number, path: string) => `cache/${path}.jpg`,
  ),
  openCapture: vi.fn(async () => {}),
}));
vi.mock("../../data/assets", () => ({
  assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined),
}));

import * as api from "../../data/api";
import ProgressRing, { RING_C } from "../../ui/ProgressRing";
import { ToastProvider } from "../../ui/Toast";
import AchievementsSection from "./AchievementsSection";
import CapturesSection from "./CapturesSection";

function ach(
  apiName: string,
  p: Partial<AchievementView> = {},
): AchievementView {
  return {
    apiName,
    name: `Nome ${apiName}`,
    description: `Desc ${apiName}`,
    hidden: false,
    iconPath: null,
    iconLockedPath: null,
    rarity: null,
    unlockedAt: null,
    softcore: false,
    ...p,
  };
}

function cap(p: Partial<Capture>): Capture {
  return {
    origin: "prisma",
    kind: "image",
    path: "C:/fotos/a.png",
    url: null,
    thumbPath: "thumb/a.jpg",
    takenAt: null,
    durationSecs: null,
    ...p,
  };
}

function tree(ui: React.ReactElement, client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>
  );
}

function wrap(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return { client, ...render(tree(ui, client)) };
}

beforeEach(() => {
  setLang("pt-BR");
  vi.clearAllMocks();
  achievements = { total: 0, unlocked: 0, items: [] };
  captures = [];
});

describe("AchievementsSection", () => {
  it("some quando total = 0", async () => {
    const { container } = wrap(<AchievementsSection id={1} />);
    await waitFor(() => expect(api.getAchievements).toHaveBeenCalled());
    expect(container.querySelector("section")).toBeNull();
  });

  it("linhas mostram nome, descrição e raridade; a oculta bloqueada diz Conquista oculta", async () => {
    achievements = {
      total: 2,
      unlocked: 1,
      items: [
        ach("h", { hidden: true, rarity: 3 }),
        ach("u", { unlockedAt: 100 }),
      ],
    };
    const { container } = wrap(<AchievementsSection id={1} />);
    await screen.findByText("Nome u");
    expect(screen.getByText("06")).toBeTruthy();
    expect(screen.getByTestId("ach-count").textContent).toBe("1/2");
    expect(screen.getAllByTestId("ach-rare")).toHaveLength(1);
    const rows = container.querySelectorAll(".ach-row");
    // a desbloqueada vem primeiro; a oculta é a segunda
    expect(rows[0].textContent).toContain("Desc u");
    expect(rows[1].textContent).toContain("Conquista oculta");
    expect(rows[1].textContent).toContain("3.0%");
    expect(screen.queryByText("Desc h")).toBeNull();
  });

  it("anel e barra recebem o progresso como transform", async () => {
    achievements = {
      total: 4,
      unlocked: 1,
      items: [ach("a", { unlockedAt: 100 }), ach("b"), ach("c"), ach("d")],
    };
    const { container } = wrap(<AchievementsSection id={1} />);
    await screen.findByText("Nome a");
    const bar = container.querySelector(".ach-progress i") as HTMLElement;
    expect(bar.style.transform).toBe("scaleX(0.25)");
    const ring = render(<ProgressRing value={0.25} />).container.querySelector(".ring-fill") as SVGElement;
    expect(Number(ring.style.strokeDashoffset)).toBeCloseTo(RING_C * 0.75, 3);
  });

  it("VER TODAS abre a lista com filtro e devolve o foco ao fechar", async () => {
    achievements = {
      total: 2,
      unlocked: 1,
      items: [ach("l"), ach("u", { unlockedAt: 100 })],
    };
    wrap(<AchievementsSection id={1} />);
    const more = await screen.findByText("VER TODAS");
    fireEvent.click(more);
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelectorAll(".ach-row")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "BLOQUEADAS" }));
    expect(dialog.querySelectorAll(".ach-row")).toHaveLength(1);
    expect(dialog.textContent).toContain("Nome l");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(more);
  });
});

describe("CapturesSection", () => {
  beforeEach(() => {
    captures = [
      cap({
        origin: "steam",
        path: "C:/s1.png",
        thumbPath: "t/s1.jpg",
        takenAt: 5,
      }),
      cap({
        origin: "game_bar",
        kind: "video",
        path: "C:/v.mp4",
        thumbPath: "t/v.jpg",
        durationSecs: 75,
      }),
      cap({
        origin: "official",
        path: null,
        url: "http://x",
        thumbPath: "t/o.jpg",
      }),
    ];
  });

  it("some sem capturas, mas chama prepareCaptures uma vez", async () => {
    captures = [];
    const { container } = wrap(<CapturesSection id={7} />);
    await waitFor(() => expect(api.prepareCaptures).toHaveBeenCalledTimes(1));
    expect(api.prepareCaptures).toHaveBeenCalledWith(7);
    expect(container.querySelector("section")).toBeNull();
  });

  it("chama prepareCaptures uma vez por id mesmo ao renderizar de novo", async () => {
    const { client, rerender } = wrap(<CapturesSection id={3} />);
    await screen.findAllByTestId("capture-cell");
    rerender(tree(<CapturesSection id={3} />, client));
    expect(api.prepareCaptures).toHaveBeenCalledTimes(1);
  });

  it("filtra por TODAS, MINHAS e OFICIAIS e mostra selo e vídeo", async () => {
    wrap(<CapturesSection id={1} />);
    expect(await screen.findAllByTestId("capture-cell")).toHaveLength(3);
    expect(
      screen.getAllByTestId("capture-badge").map((b) => b.textContent),
    ).toEqual(["STEAM", "GAME BAR", "OFICIAL"]);
    expect(screen.getByTestId("capture-video").textContent).toContain("▶ 1:15");
    fireEvent.click(screen.getByRole("button", { name: "MINHAS" }));
    expect(screen.getAllByTestId("capture-cell")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "OFICIAIS" }));
    expect(screen.getAllByTestId("capture-cell")).toHaveLength(1);
  });

  it("visualizador: prévia do jogador, cache na oficial, setas, abrir e Esc", async () => {
    wrap(<CapturesSection id={1} />);
    const cells = await screen.findAllByTestId("capture-cell");
    fireEvent.click(cells[0]);
    await waitFor(() =>
      expect(screen.getByTestId("viewer-img").getAttribute("src")).toBe(
        "asset://cache/C:/s1.png.jpg",
      ),
    );
    expect(api.capturePreview).toHaveBeenCalledWith(1, "C:/s1.png");
    expect(screen.getByTestId("viewer-info").textContent).toContain("STEAM");

    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    await waitFor(() =>
      expect(screen.getByTestId("viewer-video").textContent).toContain("1:15"),
    );
    expect(screen.getByTestId("viewer-img").getAttribute("src")).toBe(
      "asset://t/v.jpg",
    );
    expect(api.capturePreview).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "ABRIR NO WINDOWS" }));
    expect(api.openCapture).toHaveBeenCalledWith(1, "C:/v.mp4");

    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    await waitFor(() =>
      expect(screen.getByTestId("viewer-img").getAttribute("src")).toBe(
        "asset://t/o.jpg",
      ),
    );
    expect(api.capturePreview).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("button", { name: "ABRIR NO WINDOWS" }),
    ).toBeNull();
    fireEvent.keyDown(dialog, { key: "ArrowLeft" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getAllByTestId("capture-cell")[1],
      ),
    );
  });

  it("falha de prévia vira toast", async () => {
    vi.mocked(api.capturePreview).mockRejectedValueOnce({
      code: "x",
      params: {},
    });
    wrap(<CapturesSection id={1} />);
    fireEvent.click((await screen.findAllByTestId("capture-cell"))[0]);
    await waitFor(() => expect(api.capturePreview).toHaveBeenCalled());
    expect(await screen.findByText(t("error.unknown"))).toBeTruthy();
  });

  it("falha de openCapture vira toast", async () => {
    vi.mocked(api.openCapture).mockRejectedValueOnce({ code: "x", params: {} });
    wrap(<CapturesSection id={1} />);
    fireEvent.click((await screen.findAllByTestId("capture-cell"))[1]);
    fireEvent.click(
      await screen.findByRole("button", { name: "ABRIR NO WINDOWS" }),
    );
    expect(await screen.findByText(t("error.unknown"))).toBeTruthy();
  });
});

describe("CaptureViewer: foco e teclado", () => {
  beforeEach(() => {
    captures = [
      cap({ origin: "steam", path: "C:/a.png", thumbPath: "t/a.jpg" }),
      cap({ origin: "steam", path: "C:/b.png", thumbPath: "t/b.jpg" }),
    ];
  });

  /** Ouve a janela como a página do jogo: Enter jogaria e Esc voltaria. */
  function spyWindowKeys() {
    const seen: string[] = [];
    const onKey = (e: KeyboardEvent) => {
      if (!e.defaultPrevented) seen.push(e.key);
    };
    window.addEventListener("keydown", onKey);
    return { seen, stop: () => window.removeEventListener("keydown", onKey) };
  }

  it("ir até a última com o mouse não tira o foco; Enter não vaza e Esc fecha só o visualizador", async () => {
    const keys = spyWindowKeys();
    wrap(<CapturesSection id={1} />);
    fireEvent.click((await screen.findAllByTestId("capture-cell"))[0]);
    const dialog = screen.getByRole("dialog");
    const next = screen.getByRole("button", { name: "Próxima" });
    next.focus();
    fireEvent.click(next);
    expect(screen.getByTestId("viewer-info").textContent).toContain("2/2");
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(next).not.toBeDisabled();
    expect(dialog.contains(document.activeElement)).toBe(true);
    // Clicar de novo no fim não faz nada.
    fireEvent.click(next);
    expect(screen.getByTestId("viewer-info").textContent).toContain("2/2");

    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowLeft" });
    expect(screen.getByTestId("viewer-info").textContent).toContain("1/2");
    fireEvent.keyDown(dialog, { key: "Enter" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(keys.seen).toEqual([]);
    keys.stop();
  });

  it("foco que cai no nada volta para o visualizador", async () => {
    wrap(<CapturesSection id={1} />);
    fireEvent.click((await screen.findAllByTestId("capture-cell"))[0]);
    const dialog = screen.getByRole("dialog");
    const close = screen.getByRole("button", { name: "Fechar" });
    close.focus();
    close.blur();
    expect(document.activeElement).toBe(document.body);
    await waitFor(() => expect(document.activeElement).toBe(dialog));
  });

  it("Tab e Shift+Tab giram dentro do visualizador", async () => {
    wrap(<CapturesSection id={1} />);
    fireEvent.click((await screen.findAllByTestId("capture-cell"))[0]);
    const dialog = screen.getByRole("dialog");
    const buttons = Array.from(dialog.querySelectorAll("button"));
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });
});

describe("CaptureViewer: lista que muda com ele aberto", () => {
  beforeEach(() => {
    captures = [
      cap({ origin: "steam", path: "C:/a.png", thumbPath: "t/a.jpg" }),
      cap({ origin: "steam", path: "C:/b.png", thumbPath: "t/b.jpg" }),
      cap({ origin: "steam", path: "C:/c.png", thumbPath: "t/c.jpg" }),
    ];
  });

  it("lista encolhe: o índice fica no último que existe", async () => {
    const { client } = wrap(<CapturesSection id={1} />);
    fireEvent.click((await screen.findAllByTestId("capture-cell"))[2]);
    expect(screen.getByTestId("viewer-info").textContent).toContain("3/3");
    act(() => client.setQueryData(["captures", 1], captures.slice(0, 1)));
    await waitFor(() =>
      expect(screen.getByTestId("viewer-info").textContent).toContain("1/1"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("viewer-img").getAttribute("src")).toBe(
        "asset://cache/C:/a.png.jpg",
      ),
    );
  });

  it("lista vazia fecha o visualizador sem derrubar a página", async () => {
    const { client } = wrap(<CapturesSection id={1} />);
    fireEvent.click((await screen.findAllByTestId("capture-cell"))[1]);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    act(() => client.setQueryData(["captures", 1], []));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Voltar a ter capturas não reabre o visualizador sozinho.
    act(() => client.setQueryData(["captures", 1], captures));
    expect(await screen.findAllByTestId("capture-cell")).toHaveLength(3);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("falha da prévia cai na miniatura", async () => {
    vi.mocked(api.capturePreview).mockRejectedValueOnce({ code: "x", params: {} });
    wrap(<CapturesSection id={1} />);
    fireEvent.click((await screen.findAllByTestId("capture-cell"))[0]);
    await waitFor(() =>
      expect(screen.getByTestId("viewer-img").getAttribute("src")).toBe("asset://t/a.jpg"),
    );
  });
});
