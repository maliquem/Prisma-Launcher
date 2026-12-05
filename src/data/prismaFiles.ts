import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "./api";
import { keys } from "./keys";
import type { FilePeer, FileTransfer, PrismaFilesStatus } from "./types";

/** Estado dos arquivos P2P no Prisma (`cap::FILES`); só acompanha a cada 1 s durante transferências ativas. */
export const usePrismaFiles = (enabled: boolean) =>
  useQuery({
    queryKey: keys.prismaFiles,
    queryFn: () => api.prismaFilesStatus(),
    enabled,
    refetchInterval: (q) =>
      q.state.data?.transfers.some((t) => isActiveTransfer(t)) ? 1000 : false,
  });

export const hasFilesCap = (caps?: readonly string[] | null): boolean => !!caps?.includes("files");

export const isActiveTransfer = (t: FileTransfer): boolean =>
  t.state === "queued" || t.state === "running";

export function transferPercent(t: FileTransfer): number {
  if (t.totalBytes > 0) return Math.min(100, Math.round((t.doneBytes / t.totalBytes) * 100));
  return t.state === "done" ? 100 : 0;
}

export const localPeerOf = (status?: PrismaFilesStatus | null): FilePeer | null =>
  status?.peers.find((p) => p.id === "local") ?? null;

export const remotePeersOf = (status?: PrismaFilesStatus | null): FilePeer[] =>
  (status?.peers ?? []).filter((p) => p.id !== "local");

export const activeTransfersOf = (status?: PrismaFilesStatus | null): FileTransfer[] =>
  (status?.transfers ?? []).filter(isActiveTransfer);

export const onlinePeersCount = (status?: PrismaFilesStatus | null): number =>
  remotePeersOf(status).filter((p) => p.online).length;

/** Pares remotos permitidos e online com itens, colocando participantes da sessão de tela primeiro. */
export function downloadablePeersOf(status?: PrismaFilesStatus | null): FilePeer[] {
  return remotePeersOf(status)
    .filter((p) => p.online && p.allowed && p.items.length > 0)
    .sort((a, b) => Number(b.inSession) - Number(a.inSession));
}

export function routeLabel(route: string, t: (key: string) => string): string {
  const r = route.trim().toLowerCase();
  if (!r) return "";
  if (r === "direto" || r === "direct") return t("prisma.files.route.direct");
  if (r === "vpn") return t("prisma.files.route.vpn");
  if (r === "relé" || r === "rele" || r === "relay") return t("prisma.files.route.relay");
  return route;
}

export function roleLabel(role: string, t: (key: string) => string): string {
  const r = role.trim().toLowerCase();
  if (!r) return "";
  if (r === "anfitrião" || r === "anfitriao" || r === "host") return t("prisma.files.role.host");
  if (r === "visitante" || r === "guest") return t("prisma.files.role.guest");
  return role;
}

/** Ações de `cap::FILES` com invalidação imediata da consulta `keys.prismaFiles`. */
export function usePrismaFilesActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: keys.prismaFiles });
  const run = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } finally {
      void refresh();
    }
  };
  return {
    refresh,
    setActive: (on: boolean) => run(() => api.prismaFilesSetActive(on)),
    add: (paths: string[]) => run(() => api.prismaFilesAdd(paths)),
    remove: (id: number) => run(() => api.prismaFilesRemove(id)),
    download: (peerId: string, shareId: number, dest: string | null = null) =>
      run(() => api.prismaFilesDownload(peerId, shareId, dest)),
    cancel: (transferId: number) => run(() => api.prismaFilesCancel(transferId)),
  };
}
