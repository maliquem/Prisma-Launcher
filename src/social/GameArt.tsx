import { useMemo, type CSSProperties } from "react";
import { assetUrl } from "../data/assets";
import { useGames } from "../data/queries";
import { avatarColors } from "./Avatar";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** A presença diz só o nome do jogo: procura o mesmo nome na minha biblioteca para usar a arte. */
export function useGameArt(): (game: string | null | undefined) => string | null {
  const games = useGames().data;
  return useMemo(() => {
    const byName = new Map<string, string>();
    for (const g of games ?? []) {
      const art = g.bannerThumb ?? g.coverThumb;
      if (art) byName.set(norm(g.name), art);
    }
    return (game) => {
      const path = game ? byName.get(norm(game)) : undefined;
      return path ? (assetUrl(path) ?? null) : null;
    };
  }, [games]);
}

/** O jogo que mais gente da lista está jogando (o primeiro em caso de empate). */
export function topGame(games: (string | null | undefined)[]): { game: string; n: number } | null {
  const count = new Map<string, number>();
  for (const g of games) if (g) count.set(g, (count.get(g) ?? 0) + 1);
  let best: { game: string; n: number } | null = null;
  for (const [game, n] of count) if (!best || n > best.n) best = { game, n };
  return best;
}

/** Arte do jogo atrás de linhas e cabeçalhos: a do jogo na biblioteca ou um degradê com a cor do nome. */
export function GameArt({ game, url, className }: { game: string; url: string | null; className?: string }) {
  const [a1, a2] = avatarColors(game);
  const style: CSSProperties = url
    ? { backgroundImage: `url("${url}")` }
    : {
        backgroundImage: `radial-gradient(55% 75% at 72% 40%, ${a1}, transparent 62%), linear-gradient(160deg, color-mix(in oklab, ${a2} 55%, #05070a), ${a2})`,
      };
  return <span className={["art", className].filter(Boolean).join(" ")} style={style} aria-hidden />;
}
