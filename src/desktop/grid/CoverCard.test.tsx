import { setLang } from "../../data/i18n";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { GameSummary } from "../../data/types";

vi.mock("../../data/assets", () => ({
  assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined),
}));

import CoverCard from "./CoverCard";

const game: GameSummary = {
  id: 1,
  source: "steam",
  sourceId: "1",
  name: "Hollow Tide",
  installDir: "",
  launch: { kind: "uri", uri: "x" },
  installed: true,
  hidden: false,
  favorite: false,
  addedAt: 0,
  lastPlayed: null,
  metadataState: "done",
  playtimeSecs: 0,
  tags: [],
  collections: [],
  coverThumb: "C:\\thumbs\\a.jpg",
  iconThumb: null, bannerThumb: null, genres: [], platforms: [], year: null, developer: null,
};

describe("CoverCard", () => {
  beforeEach(() => setLang("pt-BR"));

  it("mostra as conquistas e a estrela só com 100%", () => {
    const { rerender } = render(
      <CoverCard game={{ ...game, achievements: { unlocked: 3, total: 42 } }} selected={false} width={120} height={180} onOpen={() => {}} />,
    );
    expect(screen.getByLabelText("Conquistas: 3 de 42")).toHaveTextContent("3/42");
    expect(screen.queryByRole("img", { name: "Todas as conquistas" })).toBeNull();
    rerender(
      <CoverCard game={{ ...game, achievements: { unlocked: 42, total: 42 } }} selected={false} width={120} height={180} onOpen={() => {}} />,
    );
    expect(screen.getByRole("img", { name: "Todas as conquistas" })).toBeInTheDocument();
  });

  it("cai na capa gerada quando a miniatura falha ao carregar", () => {
    const { container } = render(
      <CoverCard game={game} selected={false} width={120} height={180} onOpen={() => {}} />,
    );
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(screen.queryByTestId("generated-cover")).toBeNull();
    fireEvent.error(img as HTMLImageElement);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByTestId("generated-cover")).toBeInTheDocument();
  });

  it("instalado mostra o ponto na secundária e não há tarja", () => {
    const { container } = render(
      <CoverCard game={game} selected={false} width={120} height={180} onOpen={() => {}} />,
    );
    expect(container.querySelector(".cover-dot")).toHaveAttribute("data-installed", "true");
    expect(container.querySelector(".cover-badge")).toBeNull();
    expect(screen.queryByTestId("cover-veil")).toBeNull();
  });

  it("não instalado mantém o véu", () => {
    const { container } = render(
      <CoverCard
        game={{ ...game, installed: false }}
        selected={false}
        width={120}
        height={180}
       
        onOpen={() => {}}
      />,
    );
    expect(screen.getByTestId("cover-veil")).toBeInTheDocument();
    expect(container.querySelector(".cover-dot")).toHaveAttribute("data-installed", "false");
  });
});
