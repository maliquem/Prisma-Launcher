import type { Link } from "../data/types";

export type SiteIconId =
  | "steam" | "playstation" | "xbox" | "nintendo" | "gog" | "epic" | "itch"
  | "twitch" | "youtube" | "x" | "reddit" | "discord" | "wikipedia" | "fandom" | "gamefaqs";

/** `initial`: site sem logotipo, a placa mostra a inicial do nome. `color` é a do site em foco; sem logotipo, a primária. */
export interface Site {
  id: SiteIconId | "initial";
  name: string;
  color: string;
  host: string;
}

// [id, nome, cor, domínios]; casa o domínio ou qualquer subdomínio dele.
const SITES: [SiteIconId, string, string, string[]][] = [
  ["steam", "Steam", "#66c0f4", ["steampowered.com", "steamcommunity.com"]],
  ["playstation", "PlayStation Store", "#4f8cff", ["playstation.com"]],
  ["xbox", "Xbox", "#4fc94f", ["xbox.com"]],
  ["nintendo", "Nintendo", "#ff4d5a", ["nintendo.com", "nintendo.co.jp"]],
  ["gog", "GOG", "#b46cff", ["gog.com"]],
  ["epic", "Epic Games", "#e6eaf0", ["epicgames.com"]],
  ["itch", "itch.io", "#ff6b6b", ["itch.io"]],
  ["twitch", "Twitch", "#a970ff", ["twitch.tv"]],
  ["youtube", "YouTube", "#ff4a4a", ["youtube.com", "youtu.be"]],
  ["x", "X", "#e6eaf0", ["x.com", "twitter.com"]],
  ["reddit", "Reddit", "#ff6a3d", ["reddit.com"]],
  ["discord", "Discord", "#7f93ff", ["discord.com", "discord.gg"]],
  ["wikipedia", "Wikipedia", "#e6eaf0", ["wikipedia.org"]],
  ["fandom", "Fandom", "#ff4f8b", ["fandom.com"]],
  ["gamefaqs", "GameFAQs", "#6c84e8", ["gamefaqs.gamespot.com", "gamefaqs.com"]],
];

const hostOf = (url: string) => {
  try {
    return new URL(url.trim()).hostname.toLowerCase().replace(/^www\./, "") || null;
  } catch {
    return null;
  }
};

/** `castlevania.fandom.com` → "Castlevania Wiki"; o domínio raiz e `community` ficam "Fandom". */
function fandomName(host: string) {
  const sub = host.slice(0, -".fandom.com".length);
  if (!sub || sub === "community" || sub.includes(".")) return "Fandom";
  const words = sub.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return `${words.join(" ")} Wiki`;
}

/** Qual site é a URL: ícone, nome e cor. URL inválida ou domínio desconhecido: o próprio domínio (ou o texto) numa inicial. */
export function siteOf(url: string): Site {
  const host = hostOf(url);
  if (!host) return { id: "initial", name: url.trim(), color: "var(--primary)", host: "" };
  for (const [id, name, color, domains] of SITES) {
    const d = domains.find((x) => host === x || host.endsWith(`.${x}`));
    if (d) return { id, name: id === "fandom" ? fandomName(host) : name, color, host };
  }
  return { id: "initial", name: host, color: "var(--primary)", host };
}

/** O nome dado na edição vale; sem ele, o do site. Nome igual ao domínio (os links do IGDB chegam assim) conta como sem nome. */
export function linkName(l: Link) {
  const site = siteOf(l.url);
  const name = l.name.trim();
  return name && name.toLowerCase() !== site.host ? name : site.name;
}

/** Mesmo site: o mesmo ícone conhecido ou, sem ícone, o mesmo domínio. */
const siteKey = (url: string) => {
  const s = siteOf(url);
  return s.id === "initial" ? s.host || url.trim() : s.id;
};

/** Os links de Dados: os do jogo, os do PCGamingWiki de sites que ainda não estão lá e a busca no GameFAQs,
 *  calculada na hora (não é gravada). Jogo sem nome ou que já tem link do GameFAQs fica sem a busca. */
export function gameLinks(game: string, own: Link[], wiki: Link[] = []): Link[] {
  const seen = new Set(own.map((l) => siteKey(l.url)));
  const links = [...own, ...wiki.filter((l) => !seen.has(siteKey(l.url)) && seen.add(siteKey(l.url)))];
  // ™ ® © vêm no nome de algumas lojas e a busca do site não os conhece.
  const q = game.replace(/[™®©]/g, "").trim();
  if (!q || links.some((l) => siteOf(l.url).id === "gamefaqs")) return links;
  // URLSearchParams codifica o espaço como "+", como na busca do próprio site.
  return [...links, { name: "GameFAQs", url: `https://gamefaqs.gamespot.com/search?${new URLSearchParams({ game: q })}` }];
}
