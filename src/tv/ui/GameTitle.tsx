import { assetUrl } from "../../data/assets";
import type { ArtFile } from "../../data/types";

/** Logo do jogo quando há arte de logo; senão, o nome. O tamanho vem do CSS de quem usa (`.tv-logo`). */
export function GameTitle({ logo, name }: { logo?: ArtFile | null; name: string }) {
  const src = assetUrl(logo?.path ?? logo?.thumbPath);
  return src ? <img key={src} className="tv-logo" src={src} alt={name} draggable={false} /> : <>{name}</>;
}
