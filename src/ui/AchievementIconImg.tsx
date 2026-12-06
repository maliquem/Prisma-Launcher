import { useState, type ReactNode } from "react";
import { assetUrl } from "../data/assets";
import type { AchievementView } from "../data/types";

/**
 * Ícone de conquista com fallback para a arte normal (bloqueada sem `iconLockedPath`)
 * e recuo para `empty` quando a imagem falha no WebView.
 */
export function AchievementIconImg({
  a,
  decoding,
  empty = null,
}: {
  a: AchievementView;
  decoding?: "async" | "sync" | "auto";
  empty?: ReactNode;
}) {
  const [brokenSrc, setBrokenSrc] = useState<string | undefined>();
  const src = assetUrl(a.unlockedAt === null ? (a.iconLockedPath ?? a.iconPath) : a.iconPath);
  if (!src || brokenSrc === src) return <>{empty}</>;
  return <img src={src} alt="" draggable={false} decoding={decoding} onError={() => setBrokenSrc(src)} />;
}
