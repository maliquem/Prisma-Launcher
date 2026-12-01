import { useEffect, useRef, useState, type ReactNode } from "react";
import { useActivity } from "../../data/activity";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { getLang, setLang, useT } from "../../data/i18n";
import { useAfkMode, useGames, usePrisma, useRefreshLibrary, useSetting } from "../../data/queries";
import {
  ANIM_OPEN_KEY,
  ANIM_TRANSITIONS_KEY,
  OPEN_ON_CONTROLLER_KEY,
  START_FULLSCREEN_KEY,
  useScreenMode,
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
import { useFocus, useFocusAction } from "../focus/Focus";
import { GLYPH_PREFS, GLYPHS_KEY } from "../glyphs";
import { useLayer } from "../overlays/layer";
import { HintBar } from "../ui/HintBar";
import { DEFAULT_VOLUME, parseVolume, playSound, SOUNDS_KEY, VOLUME_KEY } from "../sounds";
import { OptionRow } from "../ui/OptionRow";
import { TextEntry } from "./Edit";
import { exportAllSessions } from "./Sessions";
import { useQueryClient } from "@tanstack/react-query";
import { keys } from "../../data/keys";
import { socialDisable } from "../../data/social/api";
import { useSocialSettings, useSocialStatus } from "../../data/social/queries";
import { allNetsOff, netList, netText, NOTICE_TYPES, useNetToggle, useSocialSave } from "../../desktop/settings/SocialSettings";
import { ChevronRightIcon } from "../../ui/icons";
import { openSavesPrisma, useSaveConfig, useSaves, type SteamBack, type SteamMode } from "../../data/saves";
import { SteamBackDrawer, useSteamBackDrawer } from "./Saves";
import { noBridgeText, saveErrorText } from "../../desktop/saves/parts";

/** Linha que faz algo ao apertar A (atualizar, ir ao desktop). */
export function ActionRow({
  label,
  hint,
  disabled,
  onPress,
}: {
  label: string;
  hint?: string;
  /** Fica focável para a dica explicar o motivo; o A não faz nada. */
  disabled?: boolean;
  onPress(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const press = () => {
    if (!disabled) onPress();
  };
  useFocusAction(ref, (a) => {
    if (a !== "confirm") return false;
    press();
    return true;
  });
  return (
    <div
      ref={ref}
      role="button"
      aria-disabled={disabled || undefined}
      className={`tv-opt tv-act${disabled ? " off" : ""}`}
      data-f
    >
      <div>
        {label}
        {hint && <small>{hint}</small>}
      </div>
      <i aria-hidden><ChevronRightIcon size="1em" /></i>
    </div>
  );
}

/** Seção numerada de uma tela de linhas. */
export function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="tv-sec" aria-label={title} style={{ "--k": n - 1 } as React.CSSProperties}>
      <div className="tv-lbl">
        <b>{String(n).padStart(2, "0")}</b>
        {title}
      </div>
      {children}
    </section>
  );
}

/** Aviso "Abra no desktop" e a linha que volta ao desktop. */
export function DesktopOnly({ what }: { what?: string }) {
  const t = useT();
  const { exit } = useScreenMode();
  return (
    <>
      <p className="tv-note">{what ? `${what}: ${t("tv.desktopOnly")}` : t("tv.desktopOnly")}</p>
      <ActionRow label={t("tv.menu.desktop")} onPress={() => void exit()} />
    </>
  );
}

/**
 * Raiz de tela de linhas: camada de foco sobre a tela de baixo (ao sair, o foco volta a quem a
 * abriu), B volta e o foco começa na primeira linha.
 */
export function useRowsScreen(root: React.RefObject<HTMLElement | null>, onBack: () => void, ready = true) {
  const focus = useFocus();
  useLayer(root, onBack);
  useEffect(() => {
    if (ready) focus.setFocus(root.current?.querySelector<HTMLElement>("[data-f]"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
}

const SLOT_STEPS = [5, 10, 15, 20, 30, 50];

type Entry = { label: string; initial: string; onDone(v: string): void };
// O fundo do teclado é 97% opaco: sem isto, as linhas vazam entre as teclas. visibility guarda as caixas para o foco voltar.
const HIDE = { visibility: "hidden" } as const;

/** Saves na tela cheia: as mesmas opções da aba do desktop (a lista de jogos e os emuladores ficam lá). */
function SavesSection({ onEntry, onSteamBack }: { onEntry(e: Entry): void; onSteamBack(files: SteamBack): void }) {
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
        // O desktop grava qualquer número de 1 a 50: o atual entra na volta para as setas partirem dele.
        options={[...new Set([...SLOT_STEPS, c.keepDefault])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: String(n) }))}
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
    </Section>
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
        {t(s.localOnly ? "social.set.relayLocalHint" : "social.set.relayWarn")}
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

/** Controle, sons e ícones dos botões. */
function FullscreenSection() {
  const t = useT();
  const save = useSave();
  const connect = useSetting(OPEN_ON_CONTROLLER_KEY, "false").value === "true";
  const sounds = useSetting(SOUNDS_KEY, "true").value !== "false";
  const volume = parseVolume(useSetting(VOLUME_KEY, String(DEFAULT_VOLUME)).value);
  const saved = useSetting(GLYPHS_KEY, "auto").value;
  const glyphs = GLYPH_PREFS.find((v) => v === saved) ?? "auto";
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

/** Configurações na tela cheia: as abas do desktop como seções de linhas, com as mesmas chaves e valores. */
export function Settings({ onBack }: { onBack(): void }) {
  const t = useT();
  const save = useSave();
  const toast = useToast();
  const activity = useActivity();
  const refresh = useRefreshLibrary();
  const prisma = usePrisma().data;
  const root = useRef<HTMLDivElement>(null);
  const [achBusy, setAchBusy] = useState(false);
  const [entry, setEntry] = useState<Entry | null>(null);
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

  let prismaStatus = "";
  if (prisma) {
    if (!prisma.installed) prismaStatus = t("settings.prismaNotInstalled");
    else if (!prisma.connected) prismaStatus = t("settings.prismaDisconnected");
    else
      prismaStatus = prisma.appVersion
        ? t("settings.prismaConnected", { version: prisma.appVersion })
        : t("settings.prismaConnectedNoVersion");
  }

  return (
    <div ref={root} className="tv-screen tv-lines">
      <div className="tv-rhead" style={entry ? HIDE : undefined}>
        <h1>{t("settings.title")}</h1>
      </div>
      <div className="tv-rbody" data-sy data-pad="140" style={entry ? HIDE : undefined}>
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
          <SessionRows onError={onError} />
        </Section>

        <Section n={5} title={t("settings.prisma")}>
          {prisma && <p className="tv-note">{prismaStatus}</p>}
          {prisma && !prisma.installed && (
            <ActionRow label={t("status.learnPrisma")} onPress={() => void api.prismaLearnMore().catch(onError)} />
          )}
        </Section>

        <Section n={6} title={t("settings.keys")}>
          <DesktopOnly />
        </Section>

        <SocialSection onError={onError} />

        <SavesSection onEntry={setEntry} onSteamBack={showBack} />
      </div>
      {back && <SteamBackDrawer files={back} game={null} onClose={closeBack} />}
      {entry ? (
        <TextEntry {...entry} onClose={() => setEntry(null)} />
      ) : back ? null : (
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
