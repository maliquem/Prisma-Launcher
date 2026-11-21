import { useState, type CSSProperties } from "react";
import { fromOklch } from "../data/color";
import { initials } from "../ui/GeneratedCover";
import "./social.css";

export type PresenceDot = "on" | "game" | "away" | "busy" | "off";

function hue(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 360;
}

/** Cores do gradiente, sempre as mesmas para o mesmo NodeId. */
export function avatarColors(id: string): [string, string] {
  const h = hue(id);
  return [fromOklch(0.62, 0.15, h), fromOklch(0.42, 0.13, (h + 40) % 360)];
}

type Props = {
  id: string;
  name: string;
  /** URL ou data URL da foto; sem ela, a inicial no gradiente. */
  photo?: string | null;
  size?: number;
  presence?: PresenceDot;
  className?: string;
  /** O nome já está em texto ao lado: a foto fica fora do leitor de tela. */
  decorative?: boolean;
};

/** Fotinha redonda: foto ou inicial num gradiente, com a bolinha de presença opcional. */
export function Avatar({ id, name, photo, size = 36, presence, className, decorative }: Props) {
  const [a1, a2] = avatarColors(id);
  // A foto que falha (URL ruim, dado corrompido) cai nas iniciais em vez do ícone de imagem quebrada.
  const [failed, setFailed] = useState<string | null>(null);
  const style = { "--sz": `${size}px`, "--a1": a1, "--a2": a2 } as CSSProperties;
  return (
    <span
      className={["av", className].filter(Boolean).join(" ")}
      style={style}
      data-p={presence}
      data-id={id}
      // Com o nome em texto ao lado, o leitor de tela não precisa ouvir o nome duas vezes.
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : name}
      aria-hidden={decorative || undefined}
    >
      {photo && failed !== photo ? <img src={photo} alt="" onError={() => setFailed(photo)} /> : initials(name).slice(0, 1)}
    </span>
  );
}
