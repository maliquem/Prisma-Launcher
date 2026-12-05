import { useState } from "react";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { formatBytes, formatSpeed } from "../data/format";
import { useT } from "../data/i18n";
import {
  activeTransfersOf,
  isActiveTransfer,
  onlinePeersCount,
  routeLabel,
  transferPercent,
  usePrismaFiles,
  usePrismaFilesActions,
} from "../data/prismaFiles";
import type { FilePeer } from "../data/types";
import Button from "../ui/Button";
import LoadError from "../ui/LoadError";
import Skeleton from "../ui/Skeleton";
import { useToast } from "../ui/Toast";
import { AlertIcon, ArrowLeftIcon, FilesIcon } from "./icons";
import "./social.css";

/** Painel completo de Arquivos P2P (`cap::FILES`): pares, itens locais/remotos e transferências. */
export function PrismaFilesPanel({
  inOverlay = false,
  compact = false,
  onBack,
}: {
  /** Em jogo (overlay): sem diálogos nativos do Windows; baixa para a pasta padrão do Prisma. */
  inOverlay?: boolean;
  /** Em diálogo compacto: cabeçalho mais enxuto. */
  compact?: boolean;
  onBack?: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const files = usePrismaFiles(true);
  const actions = usePrismaFilesActions();
  const [selectedId, setSelectedId] = useState("local");
  const [dest, setDest] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = (e: unknown) => toast.show(errorText(e, t), { tone: "error" });

  async function run(fn: () => Promise<unknown>, okMsg?: string) {
    setBusy(true);
    try {
      await fn();
      if (okMsg) toast.show(okMsg);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  if (files.isPending) {
    return (
      <div className="pane pf-pane">
        <div className="sk-main" aria-hidden>
          <Skeleton height={48} width="60%" />
          <Skeleton height={120} />
          <Skeleton height={120} />
        </div>
      </div>
    );
  }

  if (files.isError) {
    return (
      <div className="pane pf-pane">
        <LoadError error={files.error} onRetry={() => void files.refetch()} />
      </div>
    );
  }

  const data = files.data;
  const peers = data.peers;
  const sel: FilePeer | null = peers.find((p) => p.id === selectedId) ?? peers[0] ?? null;
  const isLocal = sel?.id === "local";
  const onlineCount = onlinePeersCount(data);
  const activeTx = activeTransfersOf(data);

  const peerMeta = (p: FilePeer) => {
    if (p.id === "local") return t("prisma.files.thisPc");
    const parts = [p.role || null];
    parts.push(
      p.inSession
        ? t("prisma.files.inSession")
        : p.online
          ? t("prisma.files.online")
          : t("prisma.files.offline"),
    );
    const route = p.online ? routeLabel(p.route, t) : "";
    if (route) parts.push(route);
    if (!p.allowed) parts.push(t("prisma.files.notAllowed"));
    return parts.filter(Boolean).join(" · ");
  };

  async function pickAdd(kind: "files" | "folders") {
    try {
      const picked = kind === "files" ? await api.pickFiles() : await api.pickFolders();
      if (!picked.length) return;
      await run(() => actions.add(picked));
    } catch (e) {
      fail(e);
    }
  }

  async function pickDest() {
    try {
      const dir = await api.pickFolder();
      if (dir) setDest(dir);
    } catch (e) {
      fail(e);
    }
  }

  return (
    <div className={`pane pf-pane${compact ? " compact" : ""}`} data-testid="prisma-files-panel">
      <header className="a-head pf-head">
        <div className="tt">
          {onBack && (
            <Button size="sm" variant="ghost" className="pf-back" onClick={onBack}>
              <ArrowLeftIcon />
              {t("common.back")}
            </Button>
          )}
          <h2>{t("prisma.files.title")}</h2>
          <p className="sub">
            <span className="dot" data-k={data.active ? "on" : "off"} aria-hidden />
            <span>{t(data.active ? "prisma.files.on" : "prisma.files.off")}</span>
            <span>·</span>
            <span>{t("prisma.files.onlinePeers", { count: onlineCount })}</span>
            {activeTx.length > 0 && (
              <>
                <span>·</span>
                <span>{t("prisma.files.activeCount", { count: activeTx.length })}</span>
              </>
            )}
          </p>
        </div>
        <div className="acts">
          <Button
            size="sm"
            variant={inOverlay ? "solid" : "outline"}
            role="switch"
            aria-checked={data.active}
            disabled={busy}
            onClick={() => void run(() => actions.setActive(!data.active))}
          >
            {t(data.active ? "prisma.files.turnOff" : "prisma.files.turnOn")}
          </Button>
          {!inOverlay && (
            <>
              <Button size="sm" variant="solid" disabled={busy} onClick={() => void pickAdd("files")}>
                {t("prisma.files.addFiles")}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void pickAdd("folders")}>
                {t("prisma.files.addFolders")}
              </Button>
            </>
          )}
        </div>
      </header>

      {!inOverlay && (
        <div className="pf-dest">
          <span className="lbl">{t("prisma.files.dest")}</span>
          <span className={`pf-dest-val${dest ? " mono" : ""}`} title={dest ?? undefined}>
            {dest ?? t("prisma.files.destDefault")}
          </span>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void pickDest()}>
            {t("prisma.files.destPick")}
          </Button>
          {dest && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDest(null)}>
              {t("prisma.files.destReset")}
            </Button>
          )}
        </div>
      )}

      <div className="pf-body">
        <section className="pf-col pf-peers" aria-label={t("prisma.files.peers")}>
          <h3 className="lbl">{t("prisma.files.peers")}</h3>
          <ul className="pf-list">
            {peers.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="a-row pf-peer"
                  aria-current={sel?.id === p.id ? "true" : undefined}
                  onClick={() => setSelectedId(p.id)}
                >
                  <span
                    className="dot"
                    data-k={!p.allowed ? "busy" : p.online && (p.id !== "local" || data.active) ? "on" : "off"}
                    aria-hidden
                  />
                  <span className="tx">
                    <b>{p.name}</b>
                    <small>{peerMeta(p)}</small>
                  </span>
                  {p.items.length > 0 && <span className="pf-count mono">{p.items.length}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section
          className="pf-col pf-items"
          aria-label={sel ? t("prisma.files.itemsOf", { name: sel.name }) : t("prisma.files.peers")}
        >
          <h3 className="lbl">{sel ? t("prisma.files.itemsOf", { name: sel.name }) : t("prisma.files.title")}</h3>
          {!sel ? (
            <p className="pf-empty">{t("prisma.files.emptyPeer")}</p>
          ) : !sel.allowed && !isLocal ? (
            <div className="pf-warn" role="status">
              <AlertIcon />
              <div className="pf-warn-tx">
                <strong>{t("prisma.files.notAllowed")}</strong>
                <p>{t("prisma.files.allowHint")}</p>
              </div>
              {!inOverlay && (
                <Button size="sm" variant="outline" onClick={() => void api.prismaOpenPage("share").catch(fail)}>
                  {t("prisma.files.openPrisma")}
                </Button>
              )}
            </div>
          ) : sel.items.length === 0 ? (
            <div className="pf-empty-box">
              <p className="pf-empty">
                {t(
                  isLocal
                    ? inOverlay
                      ? "prisma.files.emptyLocalOverlay"
                      : "prisma.files.emptyLocal"
                    : sel.online
                      ? "prisma.files.emptyPeer"
                      : "prisma.files.emptyPeerOffline",
                )}
              </p>
              {isLocal && !inOverlay && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void pickAdd("files")}>
                  {t("prisma.files.addFiles")}
                </Button>
              )}
            </div>
          ) : (
            <ul className="pf-list">
              {sel.items.map((item) => (
                <li key={item.id} className="pf-item">
                  <span className={`pf-kind${item.isDir ? " dir" : ""}`}>
                    {t(item.isDir ? "prisma.files.kindDir" : "prisma.files.kindFile")}
                  </span>
                  <div className="pf-meta">
                    <b className="pf-name" title={item.name}>
                      {item.name}
                    </b>
                    <small className="mono">
                      {item.isDir
                        ? `${formatBytes(item.bytes)} · ${t("prisma.files.dirCount", { count: item.fileCount })}`
                        : formatBytes(item.bytes)}
                    </small>
                  </div>
                  {isLocal ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => void run(() => actions.remove(item.id))}
                    >
                      {t("prisma.files.remove")}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || !sel.online || !sel.allowed}
                      onClick={() =>
                        void run(
                          () => actions.download(sel.id, item.id, inOverlay ? null : dest),
                          t("prisma.files.downloadStarted"),
                        )
                      }
                    >
                      {t("prisma.files.download")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="pf-txs" aria-label={t("prisma.files.transfers")}>
        <h3 className="lbl">{t("prisma.files.transfers")}</h3>
        {data.transfers.length === 0 ? (
          <p className="pf-empty">{t("prisma.files.noTransfers")}</p>
        ) : (
          <ul className="pf-list">
            {data.transfers.map((tx) => {
              const active = isActiveTransfer(tx);
              const pct = transferPercent(tx);
              return (
                <li key={tx.id} className="pf-tx">
                  <div className="pf-tx-top">
                    <span className="pf-tx-dir mono">
                      {t(tx.upload ? "prisma.files.upload" : "prisma.files.downloading")}
                    </span>
                    <b className="pf-name" title={tx.name}>
                      {tx.name}
                    </b>
                    <span className={`pf-st ${tx.state}`}>{t(`prisma.files.state.${tx.state}`)}</span>
                    {active && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void run(() => actions.cancel(tx.id))}
                      >
                        {t("prisma.files.cancel")}
                      </Button>
                    )}
                  </div>
                  {(active || tx.totalBytes > 0) && (
                    <div className="pf-bar" aria-hidden>
                      <span className="pf-fill" style={{ ["--p" as string]: pct / 100 }} />
                    </div>
                  )}
                  <div className="pf-tx-sub mono">
                    <span>
                      {formatBytes(tx.doneBytes)} / {formatBytes(tx.totalBytes)} ({pct}%)
                    </span>
                    {active && tx.rateBps > 0 && <span> · {formatSpeed(tx.rateBps)}</span>}
                    {tx.dest && <span title={tx.dest}> · {tx.dest}</span>}
                  </div>
                  {tx.error && (
                    <p className="pf-tx-err" role="alert">
                      {tx.error}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Atalho fixo na coluna lateral do Social para abrir o painel de Arquivos P2P. */
export function FilesNavRow({
  active,
  activeCount,
  selected,
  onOpen,
}: {
  active: boolean;
  activeCount: number;
  selected: boolean;
  onOpen: () => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      className="a-row a-files-nav"
      aria-current={selected ? "true" : undefined}
      onClick={onOpen}
    >
      <FilesIcon />
      <span className="tx">
        <b>{t("prisma.files.openPanel")}</b>
        <small>{t(active ? "prisma.files.on" : "prisma.files.off")}</small>
      </span>
      {activeCount > 0 && <span className="badge pop">{activeCount}</span>}
    </button>
  );
}
