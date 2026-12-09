import { AnimatePresence } from "motion/react";
import { useState } from "react";
import { useActivity } from "../data/activity";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { formatCount } from "../data/format";
import { useT } from "../data/i18n";
import { usePrisma, useRefreshLibrary } from "../data/queries";
import { checkNow, setPendingUpdate, usePendingUpdate } from "../data/updates";
import type { SourceId } from "../data/types";
import Button from "../ui/Button";
import { useToast } from "../ui/Toast";
import { AlertIcon, BugIcon, CoffeeIcon, DownloadIcon } from "../ui/icons";
import BugReportDialog from "./BugReportDialog";
import { useLibrary } from "./LibraryContext";
import MetadataCounter from "./MetadataQueue";

const KOFI_URL = "https://ko-fi.com/maliquem";

export default function StatusBar() {
  const t = useT();
  const lib = useLibrary();
  const toast = useToast();
  const activity = useActivity();
  const prisma = usePrisma().data;
  const refresh = useRefreshLibrary();
  const [bugOpen, setBugOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const pendingUpdate = usePendingUpdate();

  async function onCheckUpdate() {
    if (checkingUpdate) return;
    if (pendingUpdate) {
      setPendingUpdate(pendingUpdate);
      return;
    }
    setCheckingUpdate(true);
    try {
      const found = await checkNow();
      if (found) setPendingUpdate(found);
      else toast.show(t("update.upToDate"));
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      setCheckingUpdate(false);
    }
  }

  const updateLabel = checkingUpdate
    ? t("update.checking")
    : pendingUpdate
      ? t("update.statusAvailable", { version: pendingUpdate.version.replace(/^v/i, "") })
      : t("update.statusButton");

  const total = lib.games.length;
  const ready = lib.games.filter((g) => g.metadataState !== "pending").length;
  const failed = Object.keys(activity.importFailures) as SourceId[];
  const sel = lib.selectedGame;
  // No Detalhe e na página aberta da Grade, Enter joga; na Grade, abre a página.
  const onPage = lib.mode === "detail" || lib.state.pageOpen;
  const selText = !sel
    ? ""
    : onPage
      ? t(sel.installed ? "status.selectedPlay" : "status.selected", { name: sel.name })
      : t(sel.installed ? "status.selectedOpen" : "status.selectedOpenOnly", { name: sel.name });

  return (
    <footer className="statusbar">
      {prisma === undefined ? null : !prisma.installed ? (
        <Button
          variant="ghost"
          size="sm"
          className="status-link"
          onClick={() => {
            api.prismaLearnMore().catch((e: unknown) =>
              toast.show(errorText(e), { tone: "error" }),
            );
          }}
        >
          {t("status.learnPrisma")}
        </Button>
      ) : prisma.connected ? (
        <span className="label">
          {t("status.prisma")} <span className="dot-on" aria-hidden />{" "}
          <b>
            {t("status.connected")}
            {prisma.appVersion ? ` ${t("status.version", { version: prisma.appVersion })}` : ""}
          </b>
        </span>
      ) : (
        <span className="label" data-tone="dim">
          {t("status.prisma")} <span className="dot-off" aria-hidden /> <b>{t("status.disconnected")}</b>
        </span>
      )}

      <MetadataCounter ready={ready} total={total} />

      {/* Atividade anunciada ao leitor de tela quando muda (guia 1.1.3). */}
      <span role="status" className="status-activity">
      {activity.refreshing && <span className="label">{t("status.refreshing")}</span>}
      {activity.achievements && (
        <span className="label" data-tone="secondary">
          {t("status.achievements")}{" "}
          <b>
            {formatCount(activity.achievements.done)}/{formatCount(activity.achievements.total)}
          </b>
        </span>
      )}
      {!activity.achievements && activity.achievementsFailed > 0 && (
        <span className="label" data-tone="tertiary">
          {t("status.achievementsFailed", { count: activity.achievementsFailed })}
        </span>
      )}
      {activity.importing.map((s) => (
        <span className="label" key={`i-${s}`} data-tone="secondary">
          {t("activity.importing", { source: t(`source.${s}`) })}
        </span>
      ))}
      </span>
      {failed.map((s) => (
        // Falha com o motivo para o teclado e o leitor de tela; clicar tenta de novo.
        <Button
          variant="ghost"
          size="sm"
          className="status-link status-fail"
          key={`f-${s}`}
          disabled={refresh.isPending}
          title={`${t("activity.importFailed", { source: t(`source.${s}`) })} · ${t("common.retry")}`}
          aria-label={`${t("activity.importFailed", { source: t(`source.${s}`) })}. ${t("common.retry")}`}
          onClick={() => refresh.mutate(undefined, { onError: (e) => toast.show(errorText(e), { tone: "error" }) })}
        >
          <AlertIcon /> {t(`source.${s}`)}
        </Button>
      ))}

      <div className="topbar-spacer" />
      {sel && <Selected name={sel.name} text={selText} />}
      <span className="status-icons">
        <Button
          variant="icon"
          size="sm"
          className={pendingUpdate ? "status-update-ready" : undefined}
          disabled={checkingUpdate}
          aria-busy={checkingUpdate}
          aria-label={updateLabel}
          title={updateLabel}
          onClick={() => void onCheckUpdate()}
        >
          <DownloadIcon />
        </Button>
        <Button
          variant="icon"
          size="sm"
          aria-label={t("bug.button")}
          title={t("bug.button")}
          onClick={() => setBugOpen(true)}
        >
          <BugIcon />
        </Button>
        <Button
          variant="icon"
          size="sm"
          aria-label={t("kofi.button")}
          title={t("kofi.button")}
          onClick={() => {
            api.openExternal(KOFI_URL).catch((e: unknown) =>
              toast.show(errorText(e), { tone: "error" }),
            );
          }}
        >
          <CoffeeIcon />
        </Button>
      </span>
      <AnimatePresence>{bugOpen && <BugReportDialog onClose={() => setBugOpen(false)} />}</AnimatePresence>
    </footer>
  );
}

/** Nome do jogo em Geist; os atalhos que vêm depois dele, em mono. */
function Selected({ name, text }: { name: string; text: string }) {
  const keys = text.startsWith(name) ? text.slice(name.length) : null;
  return (
    <span className="label">
      {keys === null ? text : <>{name}<span className="mono">{keys}</span></>}
    </span>
  );
}
