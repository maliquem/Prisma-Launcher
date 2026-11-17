/** Favoritos do navegador do overlay: cada um abre a busca do site com o nome do jogo. */
export const FAVORITES = [
  { name: "PCGamingWiki", search: "https://www.pcgamingwiki.com/w/index.php?search={q}", home: "https://www.pcgamingwiki.com" },
  { name: "GameFAQs", search: "https://gamefaqs.gamespot.com/search?game={q}", home: "https://gamefaqs.gamespot.com" },
  { name: "Fandom", search: "https://www.fandom.com/?s={q}", home: "https://www.fandom.com" },
  { name: "StrategyWiki", search: "https://strategywiki.org/w/index.php?search={q}", home: "https://strategywiki.org" },
  { name: "IGN", search: "https://www.ign.com/search?q={q}", home: "https://www.ign.com" },
  { name: "HowLongToBeat", search: "https://howlongtobeat.com/?q={q}", home: "https://howlongtobeat.com" },
  { name: "Speedrun.com", search: "https://www.speedrun.com/search?q={q}", home: "https://www.speedrun.com" },
] as const;

export type Favorite = (typeof FAVORITES)[number];

/** A busca pelo jogo; sem nome, a página inicial do site. */
export function favoriteUrl(f: Favorite, game: string | null | undefined): string {
  const q = game?.trim();
  return q ? f.search.replace("{q}", encodeURIComponent(q)) : f.home;
}
