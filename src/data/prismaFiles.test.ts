import { afterEach, describe, expect, it } from "vitest";
import { setLang, t } from "./i18n";
import {
  activeTransfersOf,
  downloadablePeersOf,
  hasFilesCap,
  isActiveTransfer,
  localPeerOf,
  onlinePeersCount,
  remotePeersOf,
  roleLabel,
  routeLabel,
  transferPercent,
} from "./prismaFiles";
import type { FilePeer, FileTransfer, PrismaFilesStatus } from "./types";

const peer = (over: Partial<FilePeer> = {}): FilePeer => ({
  id: "p1",
  name: "PC",
  online: true,
  inSession: false,
  role: "Visitante",
  route: "direto",
  allowed: true,
  items: [{ id: 1, name: "a.zip", isDir: false, bytes: 100, fileCount: 1 }],
  ...over,
});

const tx = (over: Partial<FileTransfer> = {}): FileTransfer => ({
  id: 1,
  peerId: "p1",
  shareId: 1,
  name: "a.zip",
  upload: false,
  state: "running",
  doneBytes: 50,
  totalBytes: 200,
  rateBps: 100,
  dest: null,
  error: null,
  ...over,
});

describe("prismaFiles helpers", () => {
  afterEach(() => setLang("en"));

  it("filtra locais, remotos, sessão e transferências ativas", () => {
    const status: PrismaFilesStatus = {
      active: true,
      peers: [
        peer({ id: "local", role: "Este PC", items: [] }),
        peer({ id: "p-on", online: true, inSession: false }),
        peer({ id: "p-sess", online: true, inSession: true }),
        peer({ id: "p-block", online: true, allowed: false }),
        peer({ id: "p-off", online: false }),
      ],
      transfers: [
        tx({ id: 1, state: "running" }),
        tx({ id: 2, state: "queued", doneBytes: 0 }),
        tx({ id: 3, state: "done", doneBytes: 200 }),
      ],
    };

    expect(hasFilesCap(["watch", "files"])).toBe(true);
    expect(hasFilesCap(["watch"])).toBe(false);
    expect(localPeerOf(status)?.id).toBe("local");
    expect(remotePeersOf(status).map((p) => p.id)).toEqual(["p-on", "p-sess", "p-block", "p-off"]);
    expect(onlinePeersCount(status)).toBe(3);
    expect(downloadablePeersOf(status).map((p) => p.id)).toEqual(["p-sess", "p-on"]);
    expect(activeTransfersOf(status).map((x) => x.id)).toEqual([1, 2]);
    expect(isActiveTransfer(status.transfers[0])).toBe(true);
    expect(isActiveTransfer(status.transfers[2])).toBe(false);
    expect(transferPercent(status.transfers[0])).toBe(25);
    expect(transferPercent(tx({ totalBytes: 0, state: "done" }))).toBe(100);
  });

  it("traduz rota de acordo com idioma", () => {
    setLang("pt-BR");
    expect(routeLabel("direto", t)).toBe("direto");
    expect(routeLabel("relé", t)).toBe("relé");
    expect(roleLabel("Visitante", t)).toBe("Visitante");
    setLang("en");
    expect(routeLabel("direto", t)).toBe("direct");
    expect(routeLabel("relé", t)).toBe("relay");
    expect(routeLabel("VPN", t)).toBe("VPN");
    expect(roleLabel("Visitante", t)).toBe("Guest");
    expect(roleLabel("Anfitrião", t)).toBe("Host");
  });
});
