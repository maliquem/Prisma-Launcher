/** Lado da foto enviada aos amigos. */
export const AVATAR_PX = 128;
/** O Rust recusa acima disso (96 KB de PNG). */
const MAX_BYTES = 96 * 1024;

/** O quadrado do meio da imagem (lado = o menor dos dois). */
export function centerSquare(w: number, h: number): { sx: number; sy: number; side: number } {
  const side = Math.min(w, h);
  return { sx: Math.floor((w - side) / 2), sy: Math.floor((h - side) / 2), side };
}

/** Recorta o meio da imagem, reduz para 128×128 e devolve o PNG em base64 (sem o prefixo data:). */
export async function toAvatarPng(file: Blob): Promise<string> {
  const img = await createImageBitmap(file);
  const { sx, sy, side } = centerSquare(img.width, img.height);
  const c = document.createElement("canvas");
  c.width = c.height = AVATAR_PX;
  const g = c.getContext("2d");
  if (!g) throw new Error("canvas");
  g.imageSmoothingQuality = "high";
  g.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
  img.close();
  const b64 = c.toDataURL("image/png").split(",")[1] ?? "";
  // base64 tem 4 letras para cada 3 bytes.
  if (!b64 || (b64.length * 3) / 4 > MAX_BYTES) throw new Error("too big");
  return b64;
}
