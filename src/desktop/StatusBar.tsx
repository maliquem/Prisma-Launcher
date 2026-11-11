import { useActivity } from "../data/activity";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { formatCount } from "../data/format";
import { useT } from "../data/i18n";
import { usePrisma } from "../data/queries";
import type { SourceId } from "../data/types";
import { CornerButton } from "../ui/Corners";
import Readout from "../ui/Readout";
import { useToast } from "../ui/Toast";
import { useLibrary } from "./LibraryContext";

export default function StatusBar() {
  const t = useT();
  const lib = useLibrary();
  const toast = useToast();
  const activity = useActivity();
  const prisma = usePrisma().data;

  const total = lib.games.length;
  const ready = lib.games.filter((g) => g.metadataState !== "pending").length;
  const failed = Object.keys(activity.importFailures) as SourceId[];
  const sel = lib.selectedGame;
  // No Detalhe e na página aberta da Grade, Enter joga; na Grade, abre a página.
  const onPage = lib.mode === "detail" || lib.state.pageOpen;

  return (
    <footer className="statusbar">
      {prisma === undefined ? null : !prisma.installed ? (
        <CornerButton
          className="status-link mono"
          onClick={() => {
            api.prismaLearnMore().catch((e: unknown) =>
              toast.show(errorText(e), { tone: "error" }),
            );
          }}
        >
          {t("status.learnPrisma")}
        </CornerButton>
      ) : prisma.connected ? (
        <Readout
          label={
            <>
              {t("status.prisma")} <span className="dot-on">●</span>
            </>
          }
        >
          {t("status.connected")}
          {prisma.appVersion
            ? ` ${t("status.version", { version: prisma.appVersion })}`
            : ""}
        </Readout>
      ) : (
        <Readout
          tone="dim"
          label={
            <>
              {t("status.prisma")} <span>○</span>
            </>
          }
        >
          {t("status.disconnected")}
        </Readout>
      )}

      <Readout label={t("status.metadata")}>
        {formatCount(ready)}/{formatCount(total)}
      </Readout>

      {activity.refreshing && <Readout>{t("status.refreshing")}</Readout>}
      {activity.importing.map((s) => (
        <Readout key={`i-${s}`} tone="secondary">
          {t("activity.importing", { source: t(`source.${s}`) })}
        </Readout>
      ))}
      {failed.map((s) => (
        <Readout
          key={`f-${s}`}
          tone="tertiary"
          title={t("activity.importFailed", { source: t(`source.${s}`) })}
        >
          {t(`source.${s}`)} ✕
        </Readout>
      ))}

      <div className="topbar-spacer" />
      {sel && (
        <Readout>
          {onPage
            ? t(sel.installed ? "status.selectedPlay" : "status.selected", { name: sel.name })
            : t(sel.installed ? "status.selectedOpen" : "status.selectedOpenOnly", {
                name: sel.name,
              })}
        </Readout>
      )}
    </footer>
  );
}
