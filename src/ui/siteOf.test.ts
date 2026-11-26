import { describe, expect, it } from "vitest";
import { gameLinks, linkName, siteOf } from "./siteOf";

describe("siteOf", () => {
  it.each([
    ["https://store.steampowered.com/app/1", "steam", "Steam"],
    ["https://steamcommunity.com/app/1", "steam", "Steam"],
    ["https://www.playstation.com/games/x", "playstation", "PlayStation Store"],
    ["https://store.playstation.com/", "playstation", "PlayStation Store"],
    ["https://www.xbox.com/games", "xbox", "Xbox"],
    ["https://www.nintendo.com/store", "nintendo", "Nintendo"],
    ["https://www.gog.com/game/x", "gog", "GOG"],
    ["https://store.epicgames.com/p/x", "epic", "Epic Games"],
    ["https://dev.itch.io/game", "itch", "itch.io"],
    ["https://www.twitch.tv/dev", "twitch", "Twitch"],
    ["https://youtu.be/abc", "youtube", "YouTube"],
    ["https://x.com/dev", "x", "X"],
    ["https://twitter.com/dev", "x", "X"],
    ["https://www.reddit.com/r/x", "reddit", "Reddit"],
    ["https://discord.gg/abc", "discord", "Discord"],
    ["https://pt.wikipedia.org/wiki/X", "wikipedia", "Wikipedia"],
    ["https://www.fandom.com/", "fandom", "Fandom"],
    ["https://gamefaqs.gamespot.com/search?game=X", "gamefaqs", "GameFAQs"],
    ["https://www.gamefaqs.com/ps/1-x", "gamefaqs", "GameFAQs"],
  ])("%s → %s", (url, id, name) => {
    expect(siteOf(url)).toMatchObject({ id, name });
  });

  it("fandom usa o nome da wiki quando o subdomínio diz", () => {
    expect(siteOf("https://castlevania.fandom.com/wiki/X").name).toBe("Castlevania Wiki");
    expect(siteOf("https://the-elder-scrolls.fandom.com/").name).toBe("The Elder Scrolls Wiki");
    expect(siteOf("https://community.fandom.com/").name).toBe("Fandom");
  });

  it("não confunde domínio parecido", () => {
    expect(siteOf("https://notsteampowered.com/").id).toBe("initial");
    expect(siteOf("https://steampowered.com.evil.io/").id).toBe("initial");
  });

  it("domínio desconhecido mostra o domínio sem www, com a inicial", () => {
    expect(siteOf("https://www.konami.com/games")).toMatchObject({ id: "initial", name: "konami.com", host: "konami.com" });
  });

  it("URL inválida cai na inicial, sem estourar", () => {
    expect(siteOf("não é url")).toMatchObject({ id: "initial", name: "não é url", host: "" });
    expect(siteOf("")).toMatchObject({ id: "initial", name: "" });
  });
});

describe("gameLinks", () => {
  const store = { name: "", url: "https://store.steampowered.com/app/1" };

  it("junta no fim a busca do GameFAQs, com o espaço como +", () => {
    expect(gameLinks("Deadly Premonition", [store])).toEqual([
      store,
      { name: "GameFAQs", url: "https://gamefaqs.gamespot.com/search?game=Deadly+Premonition" },
    ]);
  });

  it("codifica o nome e tira ™ ® ©", () => {
    expect(gameLinks(" Ratchet & Clank™: Up Your Arsenal® ", [])[0].url).toBe(
      "https://gamefaqs.gamespot.com/search?game=Ratchet+%26+Clank%3A+Up+Your+Arsenal",
    );
  });

  it("não duplica um link do GameFAQs que o jogo já tem", () => {
    const own = [store, { name: "Guia", url: "https://gamefaqs.gamespot.com/ps2/1-x/faqs" }];
    expect(gameLinks("Deadly Premonition", own)).toEqual(own);
  });

  it("acrescenta os do PCGamingWiki de sites que o jogo ainda não tem, antes da busca", () => {
    const wiki = [
      { name: "", url: "https://store.steampowered.com/app/1/" },
      { name: "", url: "https://en.wikipedia.org/wiki/X" },
      { name: "IGDB", url: "https://www.igdb.com/games/x" },
      { name: "", url: "https://en.wikipedia.org/wiki/Y" },
    ];
    expect(gameLinks("X", [store], wiki).map((l) => l.url)).toEqual([
      store.url,
      "https://en.wikipedia.org/wiki/X",
      "https://www.igdb.com/games/x",
      "https://gamefaqs.gamespot.com/search?game=X",
    ]);
  });

  it("jogo sem nome fica sem a busca", () => {
    expect(gameLinks("  ", [store])).toEqual([store]);
    expect(gameLinks("", [])).toEqual([]);
  });
});

describe("linkName", () => {
  it("o nome da edição vale; sem ele, o do site", () => {
    expect(linkName({ name: " Minha loja ", url: "https://store.steampowered.com/app/1" })).toBe("Minha loja");
    expect(linkName({ name: "  ", url: "https://store.steampowered.com/app/1" })).toBe("Steam");
    // Links do IGDB chegam com o domínio como nome.
    expect(linkName({ name: "store.steampowered.com", url: "https://store.steampowered.com/app/1" })).toBe("Steam");
    expect(linkName({ name: "konami.com", url: "https://www.konami.com/" })).toBe("konami.com");
  });
});
