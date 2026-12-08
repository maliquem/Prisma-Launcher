import { useRef, useState } from "react";
import { useActivity } from "../../data/activity";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { getLang, setLang, useT } from "../../data/i18n";
import { useAddManualGame, useAfkMode, useGames, usePrisma, useRefreshLibrary, useSetting } from "../../data/queries";
import {
  ANIM_OPEN_KEY,
  ANIM_TRANSITIONS_KEY,
  OPEN_ON_CONTROLLER_KEY,
  START_FULLSCREEN_KEY,
} from "../../data/screenMode";
import { SESSION_KEYS } from "../../data/sessions";
import { THEME_KEY, parseTheme } from "../../data/settings";
import {
  COLOR_CHROME_KEY,
  COLOR_MODE_KEY,
  CUSTOM_PALETTE,
  NEUTRAL_TONE_KEY,
  PALETTE_KEY,
  PRESETS,
  paletteId,
} from "../../data/theme";
import { ON_CLOSE_KEY, parseOnClose } from "../../data/window";
import { MODE_KEY } from "../../desktop/LibraryContext";
import { APPEARANCE_OPTIONS } from "../../desktop/settings/Appearance";
import { ADBLOCK_KEY, GENERAL_OPTIONS, LANG_KEY, TRAY_KEY } from "../../desktop/settings/General";
import { LIBRARY_OPTIONS } from "../../desktop/settings/Library";
import { useSave } from "../../desktop/settings/useSave";
import { useToast } from "../../ui/Toast";
import { GLYPH_PREFS, GLYPHS_KEY } from "../glyphs";
import { HintBar } from "../ui/HintBar";
import { DEFAULT_VOLUME, parseVolume, playSound, SOUNDS_KEY, VOLUME_KEY } from "../sounds";
import { OptionRow } from "../ui/OptionRow";
import { ActionRow, DesktopOnly, Section, useRowsScreen } from "../ui/Rows";
import { TextEntry } from "./Edit";
import { exportAllSessions } from "./Sessions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { keys } from "../../data/keys";
import {
  EVERYWHERE_QK,
  GAMEBAR_QK,
  gameBarOff,
  overlayEverywhere,
  overlayShortcut,
  setGameBarOff,
  setOverlayEverywhere,
  SHORTCUT_QK,
  shortcutLabel,
  steamRestartOverlayGlobal,
  storeOverlays,
  STORES_QK,
} from "../../data/overlay";
import { socialDisable } from "../../data/social/api";
import { useSocialSettings, useSocialStatus } from "../../data/social/queries";
import { allNetsOff, netList, netText, NOTICE_TYPES, useNetToggle, useSocialSave } from "../../desktop/settings/SocialSettings";
import { openSavesPrisma, useSaveConfig, useSaves, type SaveEmulator, type SteamBack, type SteamMode } from "../../data/saves";
import { hasFilesCap, usePrismaFiles, usePrismaFilesActions } from "../../data/prismaFiles";
import { EmuSavesOverlay, GameConfigOverlay, slotStepOptions, SteamBackDrawer, useSteamBackDrawer } from "./Saves";
import { noBridgeText, saveErrorText, stateText } from "../../desktop/saves/parts";

type Entry = { label: string; initial: string; onDone(v: string): void };
// O fundo do teclado é 97% opaco: sem isto, as linhas vazam entre as teclas. visibility guarda as caixas para o foco voltar.
const HIDE = { visibility: "hidden" } as const;

const emuHint = (e: SaveEmulator, t: (k: string) => string) =>
  !e.dir
    ? t("saves.emu.lineNoDir")
    : e.saves === null
      ? t("saves.emu.undecided")
      : e.saves
        ? t(e.states ? "saves.set.emuBoth" : e.hasStates ? "saves.set.emuSaves" : "saves.emu.saves")
        : t("saves.emu.off");

/** Saves na tela cheia: configuração geral, por jogo (`GameConfigOverlay`) e Emuladores (`EmuSavesOverlay`). */
function SavesSection({
  onEntry,
  onSteamBack,
  onGameConfig,
  onEmuConfig,
}: {
  onEntry(e: Entry): void;
  onSteamBack(files: SteamBack): void;
  onGameConfig(name: string): void;
  onEmuConfig(id: string): void;
}) {
  const t = useT();
  const toast = useToast();
  const onError = (e: unknown) => toast.show(saveErrorText(e, t), { tone: "error" });
  const o = useSaves().data;
  const cfg = useSaveConfig();
  if (!o) return null;
  if (o.bridge !== "ready") {
    const noPrisma = o.bridge === "noPrisma";
    const text = noBridgeText(o, t);
    return (
      <Section n={8} title={t("settings.saves")}>
        <ActionRow
          label={text.title}
          hint={text.body}
          onPress={() => void (noPrisma ? api.downloadPrisma() : openSavesPrisma()).catch(onError)}
        />
      </Section>
    );
  }
  const c = o.config;
  // A troca do modo geral pode religar o Steam Cloud de jogos com arquivos a voltar: a gaveta avisa.
  const set = (patch: Partial<typeof c>) => void cfg.mutateAsync(patch).then((r) => void (r.length && onSteamBack(r)), onError);
  return (
    <>
      <Section n={8} title={t("settings.saves")}>
        <ActionRow label={t("saves.set.account")} hint={t("saves.set.accountHint")} onPress={() => void openSavesPrisma().catch(onError)} />
        <ActionRow
          label={t("saves.set.pc")}
          hint={`${c.pc} · ${t("saves.set.pcHint")}`}
          onPress={() =>
            onEntry({
              label: t("saves.set.pc"),
              initial: c.pc,
              onDone: (v) => {
                const pc = v.trim().slice(0, 40);
                if (pc && pc !== c.pc) set({ pc });
              },
            })
          }
        />
        <p className="tv-note">
          {t("saves.set.background")}. {t("saves.set.backgroundHint")}
        </p>
        <OptionRow
          kind="cycle"
          label={t("saves.set.slots")}
          hint={t("saves.set.slotsHint")}
          value={String(c.keepDefault)}
          // O desktop grava qualquer número de 1 a 1000: o atual entra na volta para as setas partirem dele.
          options={slotStepOptions(c.keepDefault)}
          onChange={(v) => set({ keepDefault: Number(v) })}
        />
        <OptionRow kind="toggle" label={t("saves.set.sync")} hint={t("saves.set.syncHint")} value={c.syncBeforeLaunch} onChange={(v) => set({ syncBeforeLaunch: v })} />
        <OptionRow
          kind="cycle"
          label={t("saves.set.steam")}
          hint={t(`saves.mode.${c.steamMode}Hint`)}
          value={c.steamMode}
          options={[
            { value: "together", label: t("saves.mode.together") },
            { value: "launcherOnly", label: t("saves.mode.launcherOnly") },
          ]}
          onChange={(v) => set({ steamMode: v as SteamMode })}
        />
        {o.games.length > 0 && (
          <>
            <p className="tv-note">{t("saves.set.games", { n: o.games.length })}</p>
            {o.games.map((g) => (
              <ActionRow
                key={g.name}
                label={g.name}
                hint={`${stateText(g, t)} · ${g.keep !== null ? t("saves.meta.own", { n: g.keep }) : t("saves.set.slotsGeneral")}`}
                onPress={() => onGameConfig(g.name)}
              />
            ))}
          </>
        )}
      </Section>
      {o.emulators.length > 0 && (
        <Section n={9} title={t("saves.emulators")}>
          {o.emulators.map((e) => (
            <ActionRow key={e.id} label={e.name} hint={emuHint(e, t)} onPress={() => onEmuConfig(e.id)} />
          ))}
        </Section>
      )}
    </>
  );
}

/** Adicionar jogo manual na TV: escolher .exe com nome opcional ou varrer uma pasta inteira. */
export function AddManualOverlay({ onClose }: { onClose(): void }) {
  const t = useT();
  const toast = useToast();
  const add = useAddManualGame();
  const ref = useRef<HTMLDivElement>(null);
  const [name, setName] = useState("");
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<string[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  useRowsScreen(ref, onClose);

  const file = (p: string) => p.split(/[\\/]/).pop() ?? p;

  async function pickOne() {
    if (busy) return;
    setBusy(true);
    try {
      const exe = await api.pickExe();
      if (exe === null) return;
      await add.mutateAsync({ exe, name: name.trim() || null });
      toast.show(t("tv.add.added", { name: name.trim() || file(exe) }));
      onClose();
    } catch (e) {
      toast.show(errorText(e, t), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function scan() {
    if (busy) return;
    setBusy(true);
    try {
      const folder = await api.pickFolder();
      if (folder === null) return;
      const exes = await api.scanFolder(folder);
      setFound(exes);
      setChecked(new Set());
    } catch (e) {
      toast.show(errorText(e, t), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  function toggle(p: string) {
    setChecked((s) => {
      const next = new Set(s);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  }

  async function addChecked() {
    if (!found || busy || checked.size === 0) return;
    setBusy(true);
    const failed: string[] = [];
    let added = 0;
    let lastError: unknown = null;
    for (const exe of found.filter((p) => checked.has(p))) {
      try {
        await add.mutateAsync({ exe, name: null });
        added++;
      } catch (e) {
        failed.push(exe);
        lastError = e;
      }
    }
    setBusy(false);
    if (failed.length === 0) {
      toast.show(t("tv.add.addedCount", { count: added }));
      onClose();
      return;
    }
    setFound(failed);
    setChecked(new Set(failed));
    if (lastError) toast.show(errorText(lastError, t), { tone: "error" });
  }

  return (
    <div ref={ref} className="tv-screen tv-lines" data-testid="tv-add-manual">
      <div className="tv-rhead" style={typing ? HIDE : undefined}>
        <h1>{t("add.title")}</h1>
      </div>
      <div className="tv-rbody" data-sy data-pad="140" style={typing ? HIDE : undefined}>
        <ActionRow label={t("add.name")} hint={name || t("tv.add.autoName")} onPress={() => setTyping(true)} />
        <ActionRow label={t("add.pickExe")} disabled={busy} onPress={() => void pickOne()} />
        <ActionRow label={t("add.scan")} disabled={busy} onPress={() => void scan()} />
        {found !== null && (
          found.length === 0 ? (
            <p className="tv-note">{t("add.scanEmpty")}</p>
          ) : (
            <>
              <p className="tv-note">{t("add.scanResults", { count: found.length })}</p>
              {found.map((p) => (
                <OptionRow
                  key={p}
                  kind="toggle"
                  label={file(p)}
                  hint={p}
                  value={checked.has(p)}
                  onChange={() => toggle(p)}
                />
              ))}
              <ActionRow
                label={t("add.addSelected", { count: checked.size })}
                disabled={busy || checked.size === 0}
                onPress={() => void addChecked()}
              />
            </>
          )
        )}
      </div>
      {typing ? (
        <TextEntry label={t("add.name")} initial={name} onDone={setName} onClose={() => setTyping(false)} />
      ) : (
        <HintBar
          items={[
            ["confirm", t("tv.select")],
            ["back", t("tv.back")],
          ]}
        />
      )}
    </div>
  );
}

/** Social na tela cheia: liga/desliga e avisos aqui; apelido e relay pedem teclado de verdade (desktop). */
function SocialSection({ onError }: { onError(e: unknown): void }) {
  const t = useT();
  const qc = useQueryClient();
  const save = useSocialSave();
  const on = useSocialStatus().data?.enabled ?? false;
  const s = useSocialSettings().data;
  const toggle = useNetToggle(onError);
  if (!s) return null;
  const set = (v: Parameters<typeof save>[0]) => void save(v).catch(onError);
  return (
    <Section n={7} title={t("settings.social")}>
      {!on && <p className="tv-note">{t("social.set.off")}</p>}
      <p className="tv-note">
        {t("social.set.relayCurrent", {
          relay: s.localOnly ? t("social.set.relay.local") : s.relay || t("social.set.relay.default"),
        })}
        <br />
        {t(s.localOnly ? "social.set.relayLocalHint" : s.relay ? "social.set.relayWarn" : "social.set.relayDefaultWarn")}
      </p>
      <DesktopOnly what={t("social.set.relay")} />
      <p className="tv-note">
        {t("social.set.nets")}: {t("social.set.netsTvLead")}
      </p>
      {netList(s).map(({ key, gone }) => {
        const { name, hint } = netText(t, key, gone);
        return (
          <OptionRow
            key={key}
            kind="toggle"
            label={name}
            hint={hint}
            value={!(s.netsOff ?? []).includes(key)}
            onChange={(v) => toggle(key, v)}
          />
        );
      })}
      {allNetsOff(s) && (
        <p className="tv-note" role="status">
          {t("social.set.netsNone")}
        </p>
      )}
      <OptionRow kind="toggle" label={t("social.set.showGame")} value={s.showGame ?? true} onChange={(v) => set({ showGame: v })} />
      {NOTICE_TYPES.map((k) => (
        <OptionRow
          key={k}
          kind="toggle"
          label={t(`social.set.notify.${k}`)}
          disabled={!!s.dnd}
          value={s.notify?.[k] !== false}
          onChange={(v) => set({ notify: { [k]: v } })}
        />
      ))}
      <OptionRow kind="toggle" label={t("social.set.dnd")} hint={t("social.set.dndHint")} value={!!s.dnd} onChange={(v) => set({ dnd: v })} />
      {on && (
        <ActionRow
          label={t("social.set.disable")}
          hint={t("social.set.disableHint")}
          onPress={() =>
            void socialDisable()
              .then(() => qc.invalidateQueries({ queryKey: keys.social.all }))
              .catch(onError)
          }
        />
      )}
    </Section>
  );
}

/** Os passos do volume na tela cheia (o ciclo `‹ valor ›`); um valor do meio, vindo da janela, entra na lista. */
const VOLUMES = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

/** Chave de configuração compartilhada com `TvClock` (Frente B). */
const CLOCK_FORMAT_KEY = "fullscreen.clock_format";

/** Controle, sons, relógio e ícones dos botões. */
function FullscreenSection() {
  const t = useT();
  const save = useSave();
  const connect = useSetting(OPEN_ON_CONTROLLER_KEY, "false").value === "true";
  const sounds = useSetting(SOUNDS_KEY, "true").value !== "false";
  const volume = parseVolume(useSetting(VOLUME_KEY, String(DEFAULT_VOLUME)).value);
  const saved = useSetting(GLYPHS_KEY, "auto").value;
  const glyphs = GLYPH_PREFS.find((v) => v === saved) ?? "auto";
  const clockRaw = useSetting(CLOCK_FORMAT_KEY, "24h").value;
  const clockFormat = clockRaw === "12h" ? "12h" : "24h";
  const volumes = VOLUMES.includes(volume) ? VOLUMES : [...VOLUMES, volume].sort((a, b) => a - b);
  return (
    <Section n={3} title={t("settings.grp.fullscreen")}>
      <OptionRow
        kind="toggle"
        label={t("settings.openOnController")}
        hint={t("settings.openOnControllerHint")}
        value={connect}
        onChange={(on) => save(OPEN_ON_CONTROLLER_KEY, String(on), String(connect))}
      />
      <OptionRow
        kind="cycle"
        label={t("tv.settings.clockFormat")}
        value={clockFormat}
        options={[
          { value: "24h", label: t("tv.settings.clockFormat.24h") },
          { value: "12h", label: t("tv.settings.clockFormat.12h") },
        ]}
        onChange={(v) => save(CLOCK_FORMAT_KEY, v, clockFormat)}
      />
      <OptionRow
        kind="toggle"
        label={t("settings.tvSounds")}
        hint={t("settings.tvSoundsHint")}
        value={sounds}
        onChange={(on) => save(SOUNDS_KEY, String(on), String(sounds))}
      />
      <OptionRow
        kind="cycle"
        label={t("settings.tvSoundsVolume")}
        disabled={!sounds}
        value={String(volume)}
        options={volumes.map((v) => ({ value: String(v), label: `${v}%` }))}
        onChange={(v) => save(VOLUME_KEY, v, String(volume))}
      />
      <ActionRow
        label={t("settings.tvSoundsPlay")}
        // Com os sons ligados o próprio A já toca o de confirmar; os dois juntos soariam dobrados.
        onPress={() => {
          if (!sounds) void playSound("confirm", volume);
        }}
      />
      <OptionRow
        kind="cycle"
        label={t("settings.tvGlyphs")}
        hint={t("settings.tvGlyphsHint")}
        value={glyphs}
        options={GLYPH_PREFS.map((v) => ({ value: v, label: t(`settings.tvGlyphs.${v}`) }))}
        onChange={(v) => save(GLYPHS_KEY, v, glyphs)}
      />
    </Section>
  );
}

/** A detecção de ausência e o CSV de tudo: mesmas chaves e padrões da janela. */
function SessionRows({ onError }: { onError(e: unknown): void }) {
  const t = useT();
  const save = useSave();
  const toast = useToast();
  const afk = useSetting(SESSION_KEYS.afk, "on").value !== "off";
  const minutes = useSetting(SESSION_KEYS.minutes, "10").value ?? "10";
  const mode = useAfkMode();
  const background = useSetting(SESSION_KEYS.background, "off").value === "on";
  const games = useGames().data;
  const onOff = (v: boolean) => (v ? "on" : "off");
  return (
    <>
      <OptionRow
        kind="toggle"
        label={t("settings.afk")}
        hint={t("settings.afkHint")}
        value={afk}
        onChange={(v) => save(SESSION_KEYS.afk, onOff(v), onOff(afk))}
      />
      <OptionRow
        kind="cycle"
        disabled={!afk}
        label={t("settings.afkMinutes")}
        hint={t("settings.afkMinutesHint")}
        value={minutes}
        options={["5", "10", "15", "30"].map((v) => ({ value: v, label: t("settings.minutes", { n: v }) }))}
        onChange={(v) => save(SESSION_KEYS.minutes, v, minutes)}
      />
      <OptionRow
        kind="cycle"
        disabled={!afk}
        label={t("settings.afkMode")}
        hint={t("settings.afkModeHint")}
        value={mode}
        options={(["discount", "apart"] as const).map((v) => ({ value: v, label: t(`settings.afkMode.${v}`) }))}
        onChange={(v) => save(SESSION_KEYS.mode, v, mode)}
      />
      <OptionRow
        kind="toggle"
        disabled={!afk}
        label={t("settings.afkBackground")}
        hint={t("settings.afkBackgroundHint")}
        value={background}
        onChange={(v) => save(SESSION_KEYS.background, onOff(v), onOff(background))}
      />
      <ActionRow
        label={t("settings.row.exportSessions")}
        hint={t("tv.sessions.exportHint")}
        disabled={!games}
        onPress={() =>
          void exportAllSessions(new Map((games ?? []).map((g) => [g.id, g])), mode)
            .then((path) => toast.show(t("sessions.exported", { path }), { duration: 8000 }))
            .catch(onError)
        }
      />
    </>
  );
}

/** Seção 05 Prisma: status, reconexão, capacidades ativas, Arquivos P2P e configuração do Overlay. */
function PrismaSection({ onError }: { onError(e: unknown): void }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const prisma = usePrisma().data;
  const canFiles = !!prisma?.connected && hasFilesCap(prisma.caps);
  const files = usePrismaFiles(canFiles).data;
  const fileActions = usePrismaFilesActions();
  const [reconnecting, setReconnecting] = useState(false);
  const [steamArmed, setSteamArmed] = useState(false);
  const [steamBusy, setSteamBusy] = useState(false);

  const everywhere = useQuery({ queryKey: EVERYWHERE_QK, queryFn: overlayEverywhere }).data ?? false;
  const stores = useQuery({
    queryKey: STORES_QK,
    queryFn: storeOverlays,
    enabled: everywhere,
    refetchInterval: (q) => (q.state.data?.steam === false ? 5000 : false),
  }).data;
  const shortcut = useQuery({ queryKey: SHORTCUT_QK, queryFn: overlayShortcut }).data;
  const gameBar = useQuery({ queryKey: GAMEBAR_QK, queryFn: gameBarOff }).data ?? false;

  let prismaStatus = "";
  if (prisma) {
    if (!prisma.installed) prismaStatus = t("settings.prismaNotInstalled");
    else if (!prisma.connected) prismaStatus = t("settings.prismaDisconnected");
    else
      prismaStatus = prisma.appVersion
        ? t("settings.prismaConnected", { version: prisma.appVersion })
        : t("settings.prismaConnectedNoVersion");
  }

  async function reconnect() {
    if (reconnecting) return;
    setReconnecting(true);
    try {
      const st = await api.prismaReconnect();
      qc.setQueryData(keys.prisma, st);
      void qc.invalidateQueries({ queryKey: keys.prismaOptions });
      toast.show(
        t(st.connected ? "tv.prisma.reconnected" : "settings.prismaDisconnected"),
        st.connected ? undefined : { tone: "error" },
      );
    } catch (e) {
      onError(e);
    } finally {
      setReconnecting(false);
    }
  }

  async function setEverywhere(on: boolean) {
    try {
      await setOverlayEverywhere(on);
    } catch (e) {
      onError(e);
    }
    void qc.invalidateQueries({ queryKey: EVERYWHERE_QK });
    void qc.invalidateQueries({ queryKey: STORES_QK });
  }

  async function restartSteam() {
    if (!steamArmed) return setSteamArmed(true);
    if (steamBusy) return;
    setSteamBusy(true);
    try {
      const why = await steamRestartOverlayGlobal();
      toast.show(
        t(why ? `overlay.steamRestart.${why}` : "settings.overlay.steamDone"),
        why ? { tone: "error" } : undefined,
      );
    } catch (e) {
      onError(e);
    } finally {
      setSteamBusy(false);
      setSteamArmed(false);
      void qc.invalidateQueries({ queryKey: STORES_QK });
    }
  }

  async function setGameBar(off: boolean) {
    try {
      await setGameBarOff(off);
    } catch (e) {
      onError(e);
    }
    void qc.invalidateQueries({ queryKey: GAMEBAR_QK });
  }

  return (
    <Section n={5} title={t("settings.prisma")}>
      {prisma && !prisma.installed && (
        <>
          <p className="tv-note">{prismaStatus}</p>
          <ActionRow
            label={t("status.learnPrisma")}
            hint={t("settings.row.prismaLearnHint")}
            onPress={() => void api.prismaLearnMore().catch(onError)}
          />
        </>
      )}
      {prisma && prisma.installed && (
        <ActionRow
          label={reconnecting ? t("tv.prisma.reconnecting") : t("tv.prisma.reconnect")}
          hint={prismaStatus}
          disabled={reconnecting}
          onPress={() => void reconnect()}
        />
      )}
      {prisma?.connected && (
        <div className="tv-caps-blk" aria-label={t("settings.prismaCaps")}>
          <span className="tv-lbl">{t("settings.prismaCaps")}</span>
          {prisma.caps.length > 0 ? (
            <ul className="tv-caps">
              {prisma.caps.map((c) => (
                <li key={c} className="mono">
                  {c}
                </li>
              ))}
            </ul>
          ) : (
            <p className="tv-note">{t("settings.prismaNoCaps")}</p>
          )}
        </div>
      )}
      {canFiles && files && (
        <OptionRow
          kind="toggle"
          label={t("prisma.files.title")}
          hint={t("prisma.files.tvSettingsHint")}
          value={files.active}
          onChange={(v) => void fileActions.setActive(v).catch(onError)}
        />
      )}
      <div className="tv-opts-head">
        <span className="tv-lbl">{t("tv.prisma.openOverlay")}</span>
      </div>
      <OptionRow
        kind="toggle"
        label={t("settings.overlay.everywhere")}
        hint={t("settings.overlay.everywhereHint")}
        value={everywhere}
        onChange={(v) => void setEverywhere(v)}
      />
      {everywhere && stores?.steam === false && (
        <ActionRow
          label={t(
            steamBusy
              ? "overlay.steamRestart.busy"
              : steamArmed
                ? "overlay.steamRestart.confirm"
                : "settings.overlay.steamRestart",
          )}
          hint={t(steamArmed ? "overlay.steamRestart.ask" : "settings.overlay.steamWaiting")}
          disabled={steamBusy}
          onPress={() => void restartSteam()}
        />
      )}
      {everywhere && (
        <ActionRow
          label={t("settings.overlay.restore")}
          hint={t("settings.overlay.restoreHint")}
          onPress={() => void setEverywhere(false)}
        />
      )}
      {shortcut && (
        <div className="tv-info">
          {t("settings.overlay.shortcut")}
          <b className="mono">{shortcutLabel(shortcut)}</b>
        </div>
      )}
      <OptionRow
        kind="toggle"
        label={t("settings.overlay.gameBar")}
        hint={t("settings.overlay.gameBarHint")}
        value={gameBar}
        onChange={(v) => void setGameBar(v)}
      />
    </Section>
  );
}

/** Configurações na tela cheia: as abas do desktop como seções de linhas, com as mesmas chaves e valores. */
export function Settings({ onBack }: { onBack(): void }) {
  const t = useT();
  const save = useSave();
  const toast = useToast();
  const activity = useActivity();
  const refresh = useRefreshLibrary();
  const savesOverview = useSaves().data;
  const root = useRef<HTMLDivElement>(null);
  const [achBusy, setAchBusy] = useState(false);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [adding, setAdding] = useState(false);
  const [gameCfg, setGameCfg] = useState<string | null>(null);
  const [emuCfg, setEmuCfg] = useState<string | null>(null);
  const [back, showBack, closeBack] = useSteamBackDrawer();
  useRowsScreen(root, onBack);

  const theme = parseTheme(useSetting(THEME_KEY, "system").value);
  const palette = useSetting(PALETTE_KEY, "").value ?? "";
  const toneRaw = useSetting(NEUTRAL_TONE_KEY, "neutral").value;
  const tone = APPEARANCE_OPTIONS.tone.find((x) => x === toneRaw) ?? "neutral";
  const colorMode = useSetting(COLOR_MODE_KEY, "mine").value === "game" ? "game" : "mine";
  const chrome = useSetting(COLOR_CHROME_KEY, "false").value === "true";
  const tray = useSetting(TRAY_KEY, "true").value !== "false";
  const adblock = useSetting(ADBLOCK_KEY, "true").value !== "false";
  const onClose = parseOnClose(useSetting(ON_CLOSE_KEY, "ask").value);
  const startTv = useSetting(START_FULLSCREEN_KEY, "0").value === "1" ? "1" : "0";
  const animOpen = useSetting(ANIM_OPEN_KEY, "true").value !== "false";
  const animTr = useSetting(ANIM_TRANSITIONS_KEY, "true").value !== "false";
  const mode = useSetting(MODE_KEY, "grid").value === "detail" ? "detail" : "grid";
  const lang = getLang();

  const isCustom = palette === CUSTOM_PALETTE;
  const paletteValue = paletteId(palette);
  const paletteOptions = PRESETS.map((p) => ({ value: p.id, label: t(`settings.palette.${p.id}`) }));
  // A paleta própria escolhe cores com seletor: só aparece aqui quando já está em uso.
  if (isCustom) paletteOptions.push({ value: CUSTOM_PALETTE, label: t("settings.palette.custom") });

  const refreshing = refresh.isPending || activity.refreshing;
  const onError = (e: unknown) => toast.show(errorText(e), { tone: "error" });

  const readySaves = savesOverview?.bridge === "ready" ? savesOverview : null;
  const cfgGame = gameCfg ? readySaves?.games.find((g) => g.name === gameCfg) ?? null : null;
  const cfgEmu = emuCfg ? readySaves?.emulators.find((e) => e.id === emuCfg) ?? null : null;
  const subOpen = !!(entry || adding || cfgGame || cfgEmu);

  return (
    <div ref={root} className="tv-screen tv-lines">
      <div className="tv-rhead" style={subOpen ? HIDE : undefined}>
        <h1>{t("settings.title")}</h1>
      </div>
      <div className="tv-rbody" data-sy data-pad="140" style={subOpen ? HIDE : undefined}>
        <Section n={1} title={t("settings.appearance")}>
          <OptionRow
            kind="cycle"
            label={t("settings.theme")}
            value={theme}
            options={APPEARANCE_OPTIONS.theme.map((v) => ({ value: v, label: t(`settings.theme.${v}`) }))}
            onChange={(v) => save(THEME_KEY, v, theme)}
          />
          <OptionRow
            kind="cycle"
            label={t("settings.palette")}
            value={paletteValue}
            options={paletteOptions}
            onChange={(v) => save(PALETTE_KEY, v, palette)}
          />
          <OptionRow
            kind="cycle"
            label={t("settings.tone")}
            value={tone}
            options={APPEARANCE_OPTIONS.tone.map((v) => ({ value: v, label: t(`settings.tone.${v}`) }))}
            onChange={(v) => save(NEUTRAL_TONE_KEY, v, tone)}
          />
          <OptionRow
            kind="cycle"
            label={t("settings.colorMode")}
            hint={t("settings.colorMode.hint")}
            value={colorMode}
            options={APPEARANCE_OPTIONS.colorMode.map((v) => ({ value: v, label: t(`settings.colorMode.${v}`) }))}
            onChange={(v) => save(COLOR_MODE_KEY, v, colorMode)}
          />
          <OptionRow
            kind="toggle"
            label={t("settings.colorChrome")}
            value={chrome}
            disabled={colorMode !== "game"}
            onChange={(on) => save(COLOR_CHROME_KEY, on ? "true" : "false", chrome ? "true" : "false")}
          />
          <DesktopOnly what={t("settings.palette.custom")} />
        </Section>

        <Section n={2} title={t("settings.general")}>
          <OptionRow
            kind="cycle"
            label={t("settings.language")}
            value={lang}
            options={GENERAL_OPTIONS.lang.map((v) => ({ value: v, label: t(`settings.language.${v}`) }))}
            onChange={(v) => {
              setLang(v as typeof lang);
              save(LANG_KEY, v, lang);
            }}
          />
          <OptionRow
            kind="toggle"
            label={t("settings.tray")}
            value={tray}
            onChange={(on) => save(TRAY_KEY, on ? "true" : "false", tray ? "true" : "false")}
          />
          <OptionRow
            kind="toggle"
            label={t("settings.adblock")}
            hint={t("settings.adblockHint")}
            value={adblock}
            onChange={(on) => save(ADBLOCK_KEY, on ? "true" : "false", adblock ? "true" : "false")}
          />
          <OptionRow
            kind="cycle"
            label={t("settings.onClose")}
            value={onClose}
            options={GENERAL_OPTIONS.onClose.map((v) => ({ value: v, label: t(`settings.onClose.${v}`) }))}
            onChange={(v) => save(ON_CLOSE_KEY, v, onClose)}
          />
          <OptionRow
            kind="cycle"
            label={t("settings.startFullscreen")}
            value={startTv}
            options={GENERAL_OPTIONS.startFullscreen.map((v) => ({ value: v, label: t(`settings.startFullscreen.${v}`) }))}
            onChange={(v) => save(START_FULLSCREEN_KEY, v, startTv)}
          />
          <OptionRow
            kind="toggle"
            label={t("settings.animOpen")}
            value={animOpen}
            onChange={(on) => save(ANIM_OPEN_KEY, on ? "true" : "false", animOpen ? "true" : "false")}
          />
          <OptionRow
            kind="toggle"
            label={t("settings.animTransitions")}
            value={animTr}
            onChange={(on) => save(ANIM_TRANSITIONS_KEY, on ? "true" : "false", animTr ? "true" : "false")}
          />
        </Section>

        <FullscreenSection />

        <Section n={4} title={t("settings.library")}>
          <ActionRow
            label={refreshing ? t("settings.refreshingNow") : t("settings.refreshLibrary")}
            hint={t("settings.refreshLibraryHint")}
            onPress={() => {
              if (!refreshing) refresh.mutate(undefined, { onError });
            }}
          />
          <ActionRow
            label={achBusy ? t("settings.achievementsBusy") : t("settings.refreshAchievements")}
            hint={t("settings.refreshAchievementsHint")}
            onPress={() => {
              if (achBusy) return;
              setAchBusy(true);
              api
                .refreshAchievements(null)
                .then(() => toast.show(t("settings.achievementsBackground")))
                .catch(onError)
                .finally(() => setAchBusy(false));
            }}
          />
          <OptionRow
            kind="cycle"
            label={t("settings.mode")}
            value={mode}
            options={LIBRARY_OPTIONS.mode.map((v) => ({ value: v, label: t(`topbar.mode.${v}`) }))}
            onChange={(v) => save(MODE_KEY, v, mode)}
          />
          <ActionRow label={t("add.title")} hint={t("tv.add.hint")} onPress={() => setAdding(true)} />
          <SessionRows onError={onError} />
        </Section>

        <PrismaSection onError={onError} />

        <Section n={6} title={t("settings.keys")}>
          <DesktopOnly />
        </Section>

        <SocialSection onError={onError} />

        <SavesSection onEntry={setEntry} onSteamBack={showBack} onGameConfig={setGameCfg} onEmuConfig={setEmuCfg} />
      </div>
      {adding && <AddManualOverlay onClose={() => setAdding(false)} />}
      {cfgGame && readySaves && (
        <GameConfigOverlay
          game={cfgGame}
          overview={readySaves}
          onClose={() => setGameCfg(null)}
          onSteamBack={(files, offGame) => showBack(files, offGame)}
        />
      )}
      {cfgEmu && <EmuSavesOverlay emu={cfgEmu} onClose={() => setEmuCfg(null)} />}
      {back && <SteamBackDrawer files={back.files} game={back.off?.name ?? null} off={back.off} onClose={closeBack} />}
      {entry ? (
        <TextEntry {...entry} onClose={() => setEntry(null)} />
      ) : back || subOpen ? null : (
        <HintBar
          items={[
            ["confirm", t("tv.select")],
            ["back", t("tv.back")],
          ]}
        />
      )}
    </div>
  );
}
