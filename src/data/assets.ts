import { convertFileSrc } from "@tauri-apps/api/core";

/** Caminho de arquivo local (cache de mídia) -> URL que o webview carrega. */
export function assetUrl(path: string): string;
export function assetUrl(path: string | null | undefined): string | undefined;
export function assetUrl(path: string | null | undefined): string | undefined {
  return path ? convertFileSrc(path) : undefined;
}
