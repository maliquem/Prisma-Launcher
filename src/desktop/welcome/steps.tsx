import { useState, type ComponentType, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { useActivity } from "../../data/activity";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { overlayShortcut, SHORTCUT_QK, shortcutLabel } from "../../data/overlay";
import {
  useEmulators,
  useGames,
  useHasCredential,
  usePrisma,
  useRomFolders,
  useSaveEmulator,
  useSaveRomFolder,
  useSetting,
} from "../../data/queries";
import { socialDisable, socialEnable } from "../../data/social/api";
import { useSocialSettings, useSocialStatus } from "../../data/social/queries";
import type { Emulator, PrismaDownloadOutcome } from "../../data/types";
import Button from "../../ui/Button";
import { AlertIcon } from "../../ui/icons";
import Segmented from "../../ui/Segmented";
import AddGameDialog from "../edit/AddGameDialog";
import Autostart from "../settings/Autostart";
import Backloggd from "../settings/Backloggd";
import CapturesFolder from "../settings/CapturesFolder";
import { ChoiceCards } from "../settings/Choice";
import { PlatformsTab } from "../settings/emulators/EmulatorsPage";
import { GlyphsChoice, OpenOnControllerCheck, TvSoundSettings } from "../settings/Fullscreen";
import { AdblockCheck, AutoUpdateCheck, LanguageChoice, OnCloseChoice, StartFullscreenChoice } from "../settings/General";
import Hltb from "../settings/Hltb";
import Keys, { CREDENTIALS } from "../settings/Keys";
import { METADATA_SCOPE_KEY } from "../settings/Metadata";
import { GameBarCheck, OverlayShortcut, StoreOverlayRows, useOverlayEverywhere } from "../settings/Overlay";
import { NetworkSettings, RelaySettings, useNetToggle } from "../settings/SocialSettings";
import Storage from "../settings/Storage";
import StoreAccounts from "../settings/Stores";
import { useSave } from "../settings/useSave";
import { SOURCES } from "../library";

export interface StepProps {
  /** Vai para o passo `n` (0 a 13): o "Mudar" do resumo. */
  go: (n: number) => void;
}

/** Texto de abertura, nota apagada e título de seção, como no mock. */
function Lead({ children }: { children: ReactNode }) {
  return <p className="wel-lead">{children}</p>;
}
function Dim({ children }: { children: ReactNode }) {
  return <p className="wel-dim">{children}</p>;
}
function Sec({ children }: { children: ReactNode }) {
  return <h3 className="wel-sec mono">{children}</h3>;
}

function Language() {
  const t = useT();
  return (
    <>
      <Lead>{t("welcome.language.lead")}</Lead>
      <LanguageChoice />
      <Dim>{t("welcome.later")}</Dim>
    </>
  );
}

/** Instalar ou portátil: a mesma troca das Configurações (copia os dados e reabre já neste passo). */
function Install() {
  const t = useT();
  return (
    <>
      <Lead>{t("welcome.install.lead")}</Lead>
      <Storage only="install" />
      <Dim>{t("welcome.install.later")}</Dim>
    </>
  );
}

function Folders() {
  const t = useT();
  return (
    <>
      <Lead>{t("welcome.folders.lead")}</Lead>
      <Sec>{t("welcome.folders.media")}</Sec>
      <Storage only="media" />
      <Sec>{t("welcome.folders.captures")}</Sec>
      <Lead>{t("welcome.captures.text")}</Lead>
      <CapturesFolder />
    </>
  );
}

const PRISMA_RELEASES = "https://github.com/maliquem/Prisma/releases";
const PRISMA_FEATURES = ["meter", "hdr", "sound", "fullscreen", "optimize", "replay", "share", "controller"];

function Prisma() {
  const t = useT();
  const status = usePrisma().data;
  const progress = useActivity().prismaDownload;
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<PrismaDownloadOutcome | null>(null);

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
      <span className="wel-state mono" data-state={status?.installed ? "ok" : undefined} data-testid="prisma-state">
        {status?.installed
          ? status.appVersion
            ? t("welcome.prisma.installedVersion", { version: status.appVersion })
            : t("welcome.prisma.installed")
          : t("welcome.prisma.missing")}
      </span>
      <Lead>{t("welcome.prisma.about")}</Lead>
      <ul className="wel-feat">
        {PRISMA_FEATURES.map((f) => (
          <li key={f}>{t(`welcome.prisma.feature.${f}`)}</li>
        ))}
      </ul>
      {!status?.installed && (
        <div className="set-row">
          <Button variant="outline" disabled={busy} onClick={() => void download()}>
            {busy ? t("welcome.prisma.downloading") : t("welcome.prisma.download")}
          </Button>
          <button type="button" className="wel-link" onClick={() => void api.openExternal(PRISMA_RELEASES)}>
            {t("welcome.prisma.releases")}
          </button>
        </div>
      )}
      {busy && (
        <progress
          className="wel-progress"
          aria-label={t("welcome.prisma.downloading")}
          value={pct ?? undefined}
          max={100}
        />
      )}
      {message && (
        <p
          className={outcome?.kind === "opened" ? "wel-lead" : "wel-lead err-text"}
          role={outcome?.kind === "opened" ? "status" : "alert"}
        >
          {outcome?.kind !== "opened" && <AlertIcon />}
          {message}
        </p>
      )}
    </>
  );
}

/** Lojas achadas e a conta da Epic e da GOG. A procura dos jogos só começa ao sair do resumo. */
function Stores() {
  const t = useT();
  const scan = useQuery({ queryKey: keys.stores, queryFn: api.detectStores }).data;
  const [adding, setAdding] = useState(false);
  const steam = scan?.steam;
  const active = steam?.accounts.find((a) => a.id === steam.active);
  const found = (k: string, on: boolean) => (
    <li className="wel-li" key={k}>
      <span>{t(`welcome.stores.${k}`)}</span>
      <span className="wel-state mono" data-state={on ? "ok" : undefined}>
        {t(on ? "welcome.found" : "welcome.notFound")}
      </span>
    </li>
  );
  return (
    <>
      <Lead>{t("welcome.stores.lead")}</Lead>
      {scan && (
        <ul className="wel-list" data-testid="stores-found">
          {found("steam", !!steam)}
          {steam && steam.accounts.length > 1 && active && (
            <li className="wel-li wel-li-sub">{t("welcome.stores.steamActive", { name: active.name })}</li>
          )}
          {found("epic", scan.epic)}
          {found("gog", scan.gog)}
          {found("xbox", scan.xbox)}
        </ul>
      )}
      <StoreAccounts bare />
      <Dim>{t("welcome.stores.later")}</Dim>
      <div className="set-row">
        <Button variant="ghost" onClick={() => setAdding(true)}>
          {t("welcome.stores.addFolder")}
        </Button>
      </div>
      {adding && <AddGameDialog onClose={() => setAdding(false)} />}
    </>
  );
}

/**
 * Emuladores achados no PC (marcar = cadastrar com os perfis prontos), a pasta das ROMs e o padrão por
 * plataforma. A pasta entra sem varrer: a varredura vem com a da biblioteca, ao sair do resumo.
 */
function Emulators() {
  const t = useT();
  const emus = useEmulators().data ?? [];
  const folders = useRomFolders().data ?? [];
  const saveEmu = useSaveEmulator();
  const saveFolder = useSaveRomFolder();
  const found = useQuery({ queryKey: ["welcome-find-emulators"], queryFn: api.findEmulators, staleTime: Infinity });
  const [err, setErr] = useState("");
  const fail = (e: unknown) => setErr(errorText(e, t));
  const has = (e: Emulator) => emus.some((x) => x.exe.toLowerCase() === e.exe.toLowerCase());
  const extra = (found.data ?? []).filter((e) => !has(e));

  async function addFolder() {
    try {
      const path = await api.pickFolder();
      if (!path) return;
      await saveFolder.mutateAsync({ id: null, path, platform: null, profileId: null, scan: "daily", lastScan: null });
    } catch (e) {
      fail(e);
    }
  }
  async function addExe() {
    try {
      const exe = await api.pickExe();
      if (exe) await saveEmu.mutateAsync(await api.emulatorFromExe(exe));
    } catch (e) {
      fail(e);
    }
  }

  return (
    <>
      <Lead>{t("welcome.emu.lead")}</Lead>
      <div className="wel-rows">
        {emus.map((e) => (
          <div className="wel-row" key={e.id}>
            <span className="wel-row-nm">{e.name}</span>
            <span className="wel-state mono" data-state="ok">
              {t("welcome.emu.added")}
            </span>
            <span className="wel-row-hint mono">{e.exe}</span>
          </div>
        ))}
        {extra.map((e) => (
          <div className="wel-row" key={e.exe}>
            <span className="wel-row-nm">{e.name}</span>
            <Button
              variant="outline"
              className="edit-btn"
              aria-label={t("welcome.emu.addOf", { name: e.name })}
              onClick={() => saveEmu.mutate(e, { onError: fail })}
            >
              {t("emu.addFound")}
            </Button>
            <span className="wel-row-hint mono">{e.exe}</span>
          </div>
        ))}
      </div>
      {found.isPending && <Dim>{t("emu.searching")}</Dim>}
      {found.isSuccess && emus.length + extra.length === 0 && <Dim>{t("emu.foundNone")}</Dim>}
      {err && (
        <p className="err-text" role="alert">
          <AlertIcon />
          {err}
        </p>
      )}
      <Sec>{t("welcome.emu.roms")}</Sec>
      {folders.map((f) => (
        <p className="wel-path mono" key={f.id}>
          {f.path}
        </p>
      ))}
      <div className="set-row">
        <Button variant="outline" className="edit-btn" onClick={() => void addFolder()}>
          {t("emu.addFolder")}
        </Button>
      </div>
      {emus.length > 0 && (
        <>
          <Sec>{t("welcome.emu.defaults")}</Sec>
          <PlatformsTab />
        </>
      )}
      <div className="set-row">
        <Button variant="ghost" onClick={() => void addExe()}>
          {t("welcome.emu.other")}
        </Button>
      </div>
    </>
  );
}

/** Alcance dos metadados (a mesma chave das Configurações) e as chaves das APIs. */
function Metadata() {
  const t = useT();
  const save = useSave();
  const scope = useSetting(METADATA_SCOPE_KEY, "all").value === "installed" ? "installed" : "all";
  const counts = useQuery({ queryKey: keys.metadataScope, queryFn: api.metadataScopeCounts }).data;
  return (
    <>
      <Lead>{t("welcome.meta.lead")}</Lead>
      <Segmented
        label={t("settings.metaScope")}
        value={scope}
        options={(["all", "installed"] as const).map((v) => ({ value: v, label: t(`welcome.meta.${v}`) }))}
        onChange={(v) => save(METADATA_SCOPE_KEY, v, scope)}
      />
      <Dim>{counts ? t(`welcome.meta.${scope}Hint`, { count: counts[scope] }) : t("settings.metaScopeHint")}</Dim>
      <Sec>{t("welcome.meta.keys")}</Sec>
      <Lead>{t("welcome.meta.keysLead")}</Lead>
      <Keys bare />
    </>
  );
}

/** HowLongToBeat e Backloggd (ligam e entram aqui mesmo) e o PCGamingWiki, que não tem chave nem conta. */
function Services() {
  const t = useT();
  return (
    <>
      <Lead>{t("welcome.services.intro")}</Lead>
      <Hltb bare />
      <Backloggd bare />
      <Dim>{t("welcome.services.pcgw")}</Dim>
    </>
  );
}

/** O overlay do launcher como padrão: as mesmas opções de Configurações › Overlay, em cartões. */
function Overlay() {
  const t = useT();
  const [everywhere, set] = useOverlayEverywhere();
  return (
    <>
      <Lead>{t("welcome.overlay.lead")}</Lead>
      <ChoiceCards
        label={t("welcome.overlay.lead")}
        value={everywhere ? "yes" : "no"}
        options={(["yes", "no"] as const).map((v) => ({
          value: v,
          label: t(`welcome.overlay.${v}`),
          text: t(`welcome.overlay.${v}Text`),
        }))}
        onChange={(v) => void set(v === "yes")}
      />
      {everywhere && <StoreOverlayRows set={set} />}
      <GameBarCheck />
      <OverlayShortcut />
      <Dim>{t("welcome.overlay.guide")}</Dim>
      {everywhere && <Dim>{t("welcome.overlay.undo")}</Dim>}
    </>
  );
}

/** Social: ligar pede o nome (o mesmo do primeiro uso da aba Amigos); ligado, as redes e o relay. */
function Social() {
  const t = useT();
  const qc = useQueryClient();
  const status = useSocialStatus().data;
  const s = useSocialSettings().data;
  const [want, setWant] = useState<"on" | "off" | null>(null);
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const fail = (e: unknown) => setErr(errorText(e, t));
  const toggle = useNetToggle(fail);
  const enabled = status?.enabled ?? false;
  const shown = want ?? (enabled ? "on" : "off");
  const done = () => qc.invalidateQueries({ queryKey: keys.social.all });
  const enable = useMutation({ mutationFn: socialEnable, onSuccess: done, onError: fail });
  const disable = useMutation({ mutationFn: socialDisable, onSuccess: done, onError: fail });

  return (
    <>
      <Lead>{t("welcome.social.lead")}</Lead>
      <Segmented
        label={t("welcome.step.social")}
        value={shown}
        options={(["on", "off"] as const).map((v) => ({ value: v, label: t(`welcome.social.${v}`) }))}
        onChange={(v) => {
          setErr("");
          setWant(v);
          if (v === "off" && enabled) disable.mutate();
        }}
      />
      {shown === "on" ? (
        <>
          <div className="wel-box">
            <Sec>{t("welcome.social.how")}</Sec>
            <ol>
              <li>{t("welcome.social.how1")}</li>
              <li>{t("welcome.social.how2")}</li>
              <li>{t("welcome.social.how3")}</li>
            </ol>
          </div>
          {!enabled && (
            <form
              className="wel-frow"
              onSubmit={(e) => {
                e.preventDefault();
                const n = name.trim();
                if (n) enable.mutate(n);
              }}
            >
              <label htmlFor="wel-social-name">{t("social.first.nameLabel")}</label>
              <input
                id="wel-social-name"
                className="field"
                value={name}
                maxLength={32}
                onChange={(e) => setName(e.target.value)}
              />
              <Button type="submit" variant="outline" className="edit-btn" disabled={!name.trim() || enable.isPending}>
                {t("social.first.enable")}
              </Button>
            </form>
          )}
          {enabled && s && <NetworkSettings s={s} toggle={(k, v) => (setErr(""), toggle(k, v))} />}
          {enabled && <RelaySettings />}
        </>
      ) : (
        <Dim>{t("welcome.social.later")}</Dim>
      )}
      {err && (
        <p className="err-text" role="alert">
          <AlertIcon />
          {err}
        </p>
      )}
    </>
  );
}

function Fullscreen() {
  const t = useT();
  return (
    <>
      <Lead>{t("welcome.fullscreen.lead")}</Lead>
      <StartFullscreenChoice />
      <OpenOnControllerCheck />
      <TvSoundSettings />
      <GlyphsChoice />
    </>
  );
}

function Behavior() {
  return (
    <>
      <Autostart />
      <AutoUpdateCheck />
      <AdblockCheck />
      <OnCloseChoice />
    </>
  );
}

/** As conquistas vêm sozinhas depois da procura dos jogos: aqui só avisa. */
function Achievements() {
  const t = useT();
  return (
    <>
      <Lead>{t("welcome.ach.text")}</Lead>
      <Dim>{t("welcome.ach.hint")}</Dim>
    </>
  );
}

function SavedKeys() {
  // CREDENTIALS é fixo: o número de hooks não muda entre renderizações.
  return CREDENTIALS.filter((c) => useHasCredential(c.key).data === true).length;
}

/** Cada escolha com um "Mudar" que volta ao passo dela. O botão do rodapé confirma e começa a procura. */
function Summary({ go }: StepProps) {
  const t = useT();
  const games = useGames().data ?? [];
  const info = useQuery({ queryKey: keys.installMode, queryFn: api.installMode }).data;
  const emus = useEmulators().data ?? [];
  const scope = useSetting(METADATA_SCOPE_KEY, "all").value;
  const [everywhere] = useOverlayEverywhere();
  const shortcut = useQuery({ queryKey: SHORTCUT_QK, queryFn: overlayShortcut }).data;
  const social = useSocialStatus().data;
  const startTv = useSetting("ui.start_fullscreen", "0").value === "1";
  const prisma = usePrisma().data;
  const saved = SavedKeys();

  const counts = SOURCES.map((s) => [s, games.filter((g) => g.source === s).length] as const).filter(([, n]) => n > 0);
  const rows: [string, ReactNode, number][] = [
    ["install", info ? t(`settings.installMode.${info.mode}`) : "", 1],
    ["media", info?.mediaDir ?? "", 2],
    [
      "games",
      counts.length ? counts.map(([s, n]) => `${t(`welcome.summary.src.${s}`)} ${n}`).join(" · ") : t("welcome.summary.noGames"),
      4,
    ],
    ["emulators", emus.length ? emus.map((e) => e.name).join(", ") : t("welcome.summary.none"), 5],
    [
      "metadata",
      `${t(`welcome.meta.${scope === "installed" ? "installed" : "all"}`)} · ${t("welcome.summary.keys", { count: saved, total: CREDENTIALS.length })}`,
      6,
    ],
    [
      "overlay",
      `${t(everywhere ? "welcome.summary.overlayOurs" : "welcome.summary.overlayStores")}${shortcut ? ` · ${shortcutLabel(shortcut)}` : ""}`,
      8,
    ],
    ["social", t(social?.enabled ? "welcome.social.on" : "welcome.social.off"), 9],
    ["fullscreen", t(startTv ? "welcome.summary.tvStart" : "welcome.summary.tvWindow"), 10],
    ["prisma", t(prisma?.installed ? "welcome.summary.prismaYes" : "welcome.summary.prismaNo"), 3],
  ];

  return (
    <>
      <Lead>{t("welcome.summary.lead")}</Lead>
      <dl className="wel-kv" data-testid="summary">
        {rows.map(([k, v, n]) => (
          <div key={k}>
            <dt>{t(`welcome.summary.k.${k}`)}</dt>
            <dd className={k === "media" ? "mono" : undefined}>{v}</dd>
            <dd>
              <button
                type="button"
                className="wel-link"
                aria-label={t("welcome.summary.changeOf", { what: t(`welcome.summary.k.${k}`) })}
                onClick={() => go(n)}
              >
                {t("welcome.summary.change")}
              </button>
            </dd>
          </div>
        ))}
      </dl>
      <Dim>{t("welcome.summary.after")}</Dim>
    </>
  );
}

/** Os 14 passos, na ordem do mock; os grupos do trilho cortam esta lista. */
export const STEPS: { id: string; Body: ComponentType<StepProps> }[] = [
  { id: "language", Body: Language },
  { id: "install", Body: Install },
  { id: "folders", Body: Folders },
  { id: "prisma", Body: Prisma },
  { id: "stores", Body: Stores },
  { id: "emulators", Body: Emulators },
  { id: "metadata", Body: Metadata },
  { id: "services", Body: Services },
  { id: "overlay", Body: Overlay },
  { id: "social", Body: Social },
  { id: "fullscreen", Body: Fullscreen },
  { id: "behavior", Body: Behavior },
  { id: "achievements", Body: Achievements },
  { id: "summary", Body: Summary },
];

export const GROUPS = [
  { id: "start", from: 0, to: 4 },
  { id: "library", from: 4, to: 8 },
  { id: "features", from: 8, to: 12 },
  { id: "end", from: 12, to: 14 },
] as const;
