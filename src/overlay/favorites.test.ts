import { describe, expect, it } from "vitest";
import { FAVORITES, favoriteUrl } from "./favorites";

describe("favoritos do navegador", () => {
  it("buscam o nome do jogo, codificado", () => {
    const gf = FAVORITES.find((f) => f.name === "GameFAQs")!;
    expect(favoriteUrl(gf, "Chrono Trigger")).toBe("https://gamefaqs.gamespot.com/search?game=Chrono%20Trigger");
    expect(favoriteUrl(gf, "Ys I & II")).toContain("Ys%20I%20%26%20II");
  });
  it("sem jogo abrem a página inicial; todos têm o {q}", () => {
    for (const f of FAVORITES) {
      expect(favoriteUrl(f, "  ")).toBe(f.home);
      expect(f.search).toContain("{q}");
    }
  });
});
