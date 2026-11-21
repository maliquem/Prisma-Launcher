import { useEffect, useRef, useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import * as api from "../../data/api";
import { useActivity } from "../../data/activity";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { AlertIcon } from "../../ui/icons";
import { keys } from "../../data/keys";
import { useGames, useHasCredential, usePrisma } from "../../data/queries";
import type { PrismaDownloadOutcome } from "../../data/types";
import Button from "../../ui/Button";
import AddGameDialog from "../edit/AddGameDialog";
import Autostart from "../settings/Autostart";
import Backloggd from "../settings/Backloggd";
import CapturesFolder from "../settings/CapturesFolder";
import Keys, { CREDENTIALS } from "../settings/Keys";
import { AutoUpdateCheck, LanguageChoice, OnCloseChoice, StartFullscreenChoice } from "../settings/General";
import Hltb from "../settings/Hltb";
import StoreAccounts from "../settings/Stores";
import { SOURCES } from "../library";
import { importAchievementsAfterScan } from "./afterScan";

export interface StepProps {
  /** Grava `welcome.done` e vai para a biblioteca. */
  onFinish: () => void;
}

function Language() {
  return <LanguageChoice />;
}

function Behavior() {
  return (
    <>
      <Autostart />
      <OnCloseChoice />
      <StartFullscreenChoice />
      <AutoUpdateCheck />
    </>
  );
}

function Achievements() {
  const t = useT();
  const [queued, setQueued] = useState(false);
  return (
    <div className="set-field">
      <p className="welcome-text">{t("welcome.ach.text")}</p>
      <div className="set-row">
        <Button
          variant="outline"
          disabled={queued}
          onClick={() => {
            setQueued(true);
            importAchievementsAfterScan();
          }}
        >
          {queued ? t("welcome.ach.queued") : t("welcome.ach.import")}
        </Button>
      </div>
      <p className="set-hint">{t("welcome.ach.hint")}</p>
    </div>
  );
}

const PRISMA_RELEASES = "https://github.com/maliquem/Prisma/releases";

function Prisma() {
  const t = useT();
  const status = usePrisma().data;
  const progress = useActivity().prismaDownload;
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<PrismaDownloadOutcome | null>(null);

  if (status?.installed) {
    return (
      <p className="welcome-text" data-testid="prisma-installed">
        {status.appVersion
          ? t("welcome.prisma.installedVersion", { version: status.appVersion })
          : t("welcome.prisma.installed")}
      </p>
    );
  }

  async function download() {
    setBusy(true);
    setOutcome(null);
    try {
      setOutcome(await api.downloadPrisma());
    } catch (e) {
      setOutcome({ kind: "failed", message: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  const pct = progress && progress.total > 0 ? Math.round((progress.got / progress.total) * 100) : null;
  const message =
    outcome?.kind === "opened"
      ? t("welcome.prisma.opened", { version: outcome.version })
      : outcome?.kind === "incompatible"
        ? t("welcome.prisma.incompatible", { tag: outcome.tag })
        : outcome?.kind === "badSignature"
          ? t("welcome.prisma.badSignature")
          : outcome?.kind === "failed"
            ? t("welcome.prisma.failed", { message: outcome.message })
            : null;

  return (
    <>
      <p className="welcome-text">{t("welcome.prisma.about")}</p>
      <ul className="welcome-list">
        {PRISMA_FEATURES.map((f) => (
          <li key={f}>{t(`welcome.prisma.feature.${f}`)}</li>
        ))}
      </ul>
      <div className="set-row">
        <Button variant="outline" disabled={busy} onClick={download}>
          {busy ? t("welcome.prisma.downloading") : t("welcome.prisma.download")}
        </Button>
      </div>
      {busy && (
        <progress
          className="welcome-progress"
          aria-label={t("welcome.prisma.downloading")}
          value={pct ?? undefined}
          max={100}
        />
      )}
      {message && (
        <p
          className={outcome?.kind === "opened" ? "welcome-text" : "welcome-text err-text"}
          role={outcome?.kind === "opened" ? "status" : "alert"}
        >
          {outcome?.kind !== "opened" && <AlertIcon />}
          {message}
        </p>
      )}
      {outcome && outcome.kind !== "opened" && (
        <div className="set-row">
          <Button variant="outline" onClick={() => void api.openExternal(PRISMA_RELEASES)}>
            {t("welcome.prisma.releases")}
          </Button>
        </div>
      )}
    </>
  );
}

const PRISMA_FEATURES = ["meter", "hdr", "sound", "fullscreen", "optimize", "replay", "share", "controller"];

function Stores() {
  const t = useT();
  const scan = useQuery({ queryKey: keys.stores, queryFn: api.detectStores }).data;
  const refreshing = useActivity().refreshing;
  const [adding, setAdding] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void api.refreshLibrary().catch(() => {});
  }, []);

  const steam = scan?.steam;
  const active = steam?.accounts.find((a) => a.id === steam.active);
  return (
    <>
      {scan && (
        <ul className="welcome-list" data-testid="stores-found">
          <li>
            {steam
              ? t("welcome.stores.steamFound", { count: steam.accounts.length })
              : t("welcome.stores.steamMissing")}
            {steam && steam.accounts.length > 1 && active
              ? ` ${t("welcome.stores.steamActive", { name: active.name })}`
              : null}
          </li>
          <li>{scan.epic ? t("welcome.stores.epicFound") : t("welcome.stores.epicMissing")}</li>
          <li>{scan.gog ? t("welcome.stores.gogFound") : t("welcome.stores.gogMissing")}</li>
          <li>{scan.xbox ? t("welcome.stores.xboxFound") : t("welcome.stores.xboxMissing")}</li>
        </ul>
      )}
      <StoreAccounts bare />
      <p className="welcome-text" aria-live="polite">
        {refreshing ? t("welcome.stores.scanning") : t("welcome.stores.scanned")}
      </p>
      <div className="set-row">
        <Button variant="outline" onClick={() => setAdding(true)}>
          {t("welcome.stores.addFolder")}
        </Button>
      </div>
      {adding && <AddGameDialog onClose={() => setAdding(false)} />}
    </>
  );
}

function ApiKeys() {
  return <Keys bare />;
}

/** HowLongToBeat e Backloggd (ligam e entram aqui mesmo) e o PCGamingWiki, que não tem chave nem conta. */
function Services() {
  const t = useT();
  return (
    <>
      <p className="welcome-text">{t("welcome.services.intro")}</p>
      <Hltb bare />
      <Backloggd bare />
      <p className="welcome-text">{t("welcome.services.pcgw")}</p>
    </>
  );
}

function Captures() {
  const t = useT();
  return (
    <>
      <p className="welcome-text">{t("welcome.captures.text")}</p>
      <CapturesFolder />
    </>
  );
}


function SavedKeys() {
  const t = useT();
  // CREDENTIALS é fixo: o número de hooks não muda entre renderizações.
  const saved = CREDENTIALS.filter((c) => useHasCredential(c.key).data === true).length;
  return <li>{t("welcome.summary.keys", { count: saved, total: CREDENTIALS.length })}</li>;
}

function Summary({ onFinish }: StepProps) {
  const t = useT();
  const games = useGames().data ?? [];
  const prisma = usePrisma().data;
  const activity = useActivity();
  const running = [
    activity.refreshing ? t("welcome.summary.runningLibrary") : null,
    activity.achievements ? t("welcome.summary.runningAchievements", activity.achievements) : null,
  ].filter((s): s is string => s !== null);

  return (
    <>
      <ul className="welcome-list" data-testid="summary">
        {SOURCES.map((s) => (
          <li key={s}>
            {t(`welcome.summary.source.${s}`, { count: games.filter((g) => g.source === s).length })}
          </li>
        ))}
        <SavedKeys />
        <li>{prisma?.installed ? t("welcome.summary.prismaYes") : t("welcome.summary.prismaNo")}</li>
      </ul>
      {running.length > 0 && (
        <p className="welcome-text" aria-live="polite">
          {t("welcome.summary.running", { what: running.join(", ") })}
        </p>
      )}
      <div className="set-row">
        <Button onClick={onFinish}>{t("welcome.summary.go")}</Button>
      </div>
    </>
  );
}

export const STEPS: { id: string; Body: ComponentType<StepProps> }[] = [
  { id: "language", Body: Language },
  { id: "prisma", Body: Prisma },
  { id: "stores", Body: Stores },
  { id: "keys", Body: ApiKeys },
  { id: "services", Body: Services },
  { id: "captures", Body: Captures },
  { id: "behavior", Body: Behavior },
  { id: "achievements", Body: Achievements },
  { id: "summary", Body: Summary },
];
