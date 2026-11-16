import { useActivity } from "../data/activity";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { formatCount } from "../data/format";
import { useT } from "../data/i18n";
import { usePrisma } from "../data/queries";
import type { SourceId } from "../data/types";
import Button from "../ui/Button";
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
          {t("status.prisma")} <span className="dot-on">●</span>{" "}
          <b>
            {t("status.connected")}
            {prisma.appVersion ? ` ${t("status.version", { version: prisma.appVersion })}` : ""}
          </b>
        </span>
      ) : (
        <span className="label" data-tone="dim">
          {t("status.prisma")} <span>○</span> <b>{t("status.disconnected")}</b>
        </span>
      )}

      <span className="label">
        {t("status.metadata")}{" "}
        <b>
          {formatCount(ready)}/{formatCount(total)}
        </b>
      </span>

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
      {failed.map((s) => (
        <span
          className="label"
          key={`f-${s}`}
          data-tone="tertiary"
          title={t("activity.importFailed", { source: t(`source.${s}`) })}
        >
          {t(`source.${s}`)} ✕
        </span>
      ))}

      <div className="topbar-spacer" />
      {sel && <Selected name={sel.name} text={selText} />}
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
