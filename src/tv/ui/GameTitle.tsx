import { assetUrl } from "../../data/assets";
import type { ArtFile } from "../../data/types";
import { useTrimmedLogo } from "../../ui/useTrimmedLogo";

/** Logo do jogo (sem a margem transparente, para ocupar o espaço todo) quando há arte de logo; senão, o nome. O tamanho vem do CSS de quem usa (`.tv-logo`). */
export function GameTitle({ logo, name }: { logo?: ArtFile | null; name: string }) {
  const orig = assetUrl(logo?.path ?? logo?.thumbPath);
  const src = useTrimmedLogo(orig);
  return src ? <img key={orig} className="tv-logo" src={src} alt={name} draggable={false} /> : <>{name}</>;
}
