import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { useGame, usePcgw, usePrisma, usePrismaOptions } from "../../data/queries";
import type {
  GameOption,
  GameOptions,
  HdrMode,
  PrismaSet,
  ReplayResolution,
  ShareMode,
} from "../../data/types";
import Button from "../../ui/Button";
import {
  BoltIcon,
  ChevronIcon,
  FilesIcon,
  FullscreenIcon,
  HdrIcon,
  MeterIcon,
  PadIcon,
  ReplayIcon,
  ShareIcon,
  SoundIcon,
} from "../../ui/icons";
import { DUR, EASE_SMOOTH } from "../../ui/motion";
import Popover from "../../ui/Popover";
import Segmented from "../../ui/Segmented";
import { useToast } from "../../ui/Toast";
import { activeTransfersOf, onlinePeersCount, usePrismaFiles, usePrismaFilesActions } from "../../data/prismaFiles";
import { socialOpenFriends, socialStatus } from "../../data/social/api";
import { PrismaFilesPanel } from "../../social/PrismaFilesPanel";
import DialogFrame from "../edit/DialogFrame";
import {
  autoHdrOptions,
  autoHdrParse,
  autoHdrValue,
  deviceOptions,
  eqOptions,
  FPS_MAX,
  FPS_MIN,
  hasCap,
  hdrCaps,
  hdrModes,
  nativeOptions,
  nativeParse,
  nativeValue,
  padProfileOptions,
  powerPlanOptions,
  presetOptions,
  recordingState,
  replayRangeOptions,
  replayResolutionOptions,
  replaySecsOptions,
  replayTargetOptions,
} from "../../data/prismaOptions";
import InvitePanel, { CopyRow } from "./InvitePanel";
import "../../ui/fields.css";

type MenuId = "meter" | "hdr" | "pad" | "sound" | "share" | "replay";

/** Chave liga/desliga com a bolinha que desliza. */
function Switch({
  on,
  label,
  disabled,
  onChange,
  icon,
  className = "pmenu-switch",
}: {
  on: boolean;
  label: ReactNode;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  icon?: ReactNode;
  className?: string;
}) {
  const isBar = className.includes("prisma-btn");
  return (
    <Button
      variant={isBar ? "outline" : "ghost"}
      size={isBar ? "sm" : "md"}
      role="switch"
      aria-checked={on}
      disabled={disabled}
      className={className}
      onClick={() => onChange(!on)}
    >
      {icon}
      <span className="pswitch-label">{label}</span>
      <span className="pswitch-knob" aria-hidden />
    </Button>
  );
}

/** Linha de um menu: rótulo à esquerda (`label htmlFor` quando há campo), controle à direita. */
function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="pmenu-row">
      {htmlFor ? (
        <label className="pmenu-label mono" htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <span className="pmenu-label mono">{label}</span>
      )}
      {children}
    </div>
  );
}

/** Controles que ainda não dá para usar: aparecem desligados, com o motivo embaixo. */
function Gate({
  ok,
  note,
  children,
}: {
  ok: boolean;
  note: string | null;
  children: ReactNode;
}) {
  if (ok) return <>{children}</>;
  return (
    <fieldset className="pmenu-later" disabled title={note ?? undefined}>
      {children}
      {note && <p className="pmenu-note">{note}</p>}
    </fieldset>
  );
}

/**
 * Seção HDR e shaders (janela, TV e overlay): o que foge do padrão vira a etiqueta "ajustado"; o que
 * o PCGamingWiki sabe do HDR próprio fica numa linha à parte. Modo, HDR próprio e shaders só aparecem
 * com as capacidades que o Prisma anuncia (`hdrCaps`).
 */
export function useHdrInfo(gameId: number, g: GameOptions | null) {
  const prisma = usePrisma().data;
  // Gravado a cada abertura: o Prisma abriu o jogo com o HDR dele.
  const byPrisma = useGame(gameId).data?.overrides["hdr.prisma"] === "1";
  const wiki = usePcgw(gameId).data?.data?.hdr ?? "unknown";
  const caps = hdrCaps(prisma?.caps ?? []);
  return {
    adjusted:
      byPrisma ||
      !!g?.hdrOnLaunch ||
      (g != null &&
        (g.autoHdr !== null ||
          (caps.mode && g.hdrMode !== "default") ||
          (caps.native && g.nativeHdr !== null) ||
          (caps.shaders && g.shaders))),
    wiki: `prisma.hdr.wiki.${wiki}`,
    canProfile: !!prisma?.connected && prisma.caps.includes("page.game_profile"),
    caps,
  };
}

/** Grava o exe do jogo no Prisma e põe o jogo nas listas dele com o que já valia. */
export async function enableGameOptions(gameId: number, exe: string) {
  await api.prismaSetExe(gameId, exe);
  const g = (await api.prismaOptions(gameId)).game;
  if (!g) return;
  const join: GameOption[] = [
    { fullscreenizer: g.fullscreenizer },
    { meter: g.meter },
    { audio_out: g.audioOutId },
  ];
  // Cada lista é um pedido; uma que falhe (Prisma sem a capacidade) não impede as outras.
  await Promise.allSettled(
    join.map((value) => api.prismaSet(gameId, { key: "game", value })),
  );
}

/**
 * O launcher ainda não sabe o exe do jogo (aberto pela Steam e nunca visto rodando): pergunta se
 * ela quer habilitar as opções dele. O exe sai da pasta do jogo; com mais de um candidato, ela
 * escolhe. Depois, o jogo entra nas listas do Prisma (Fullscreenizer, Medidor, Som) com o que
 * já valia, sem precisar abrir o jogo.
 */
export function EnableGame({
  gameId,
  onDone,
}: {
  gameId: number;
  onDone: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const [list, setList] = useState<string[] | null>(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);

  async function enable(exe: string) {
    setBusy(true);
    try {
      await enableGameOptions(gameId, exe);
      onDone();
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  async function start() {
    setBusy(true);
    try {
      const found = await api.prismaExeCandidates(gameId);
      if (found.length === 1) return void (await enable(found[0]));
      setList(found);
      setPick(found[0] ?? "");
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  const file = (p: string) => p.split(/[\\/]/).pop() ?? p;

  return (
    <div
      className="prisma-enable"
      role="group"
      aria-label={t("prisma.enableAsk")}
    >
      {list === null ? (
        <>
          <span className="prisma-enable-text">{t("prisma.enableAsk")}</span>
          <Button size="sm" className="pmenu-action" disabled={busy} onClick={start}>
            {t("prisma.enable")}
          </Button>
        </>
      ) : list.length === 0 ? (
        <span className="prisma-enable-text">{t("prisma.enableNone")}</span>
      ) : (
        <>
          <span className="prisma-enable-text">{t("prisma.enablePick")}</span>
          <select
            className="field pmenu-select"
            aria-label={t("prisma.enablePick")}
            value={pick}
            onChange={(e) => setPick(e.target.value)}
          >
            {list.map((p) => (
              <option key={p} value={p} title={p}>
                {file(p)}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            className="pmenu-action"
            disabled={busy || !pick}
            onClick={() => enable(pick)}
          >
            {t("prisma.enable")}
          </Button>
        </>
      )}
    </div>
  );
}

/**
 * Barra do Prisma: só conectado. Oito itens na ordem pedida; os seis primeiros abrem um menu logo
 * abaixo deles, os dois últimos são chaves. As opções são do jogo da página: o Prisma as guarda
 * pelo exe e as aplica quando ele abre. Com um menu aberto ou um convite esperando, a barra relê o
 * Prisma a cada 1,5 s, e o que mudar lá aparece aqui (a última mudança vale, venha de onde vier).
 */
export default function PrismaBar({ gameId }: { gameId: number }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const uid = useId();
  const prisma = usePrisma().data;
  const connected = !!prisma?.connected;
  const [menu, setMenu] = useState<MenuId | null>(null);
  const [waitingInvite, setWaitingInvite] = useState(false);
  const opts = usePrismaOptions(
    gameId,
    connected,
    waitingInvite || (menu !== null && !prisma?.caps.includes("watch")) ? 1500 : false,
  ).data;
  const g = opts?.game ?? null;
  const invite = g?.invite ?? null;
  const anchors = useRef<Record<MenuId, { current: HTMLButtonElement | null }>>(
    {
      meter: { current: null },
      hdr: { current: null },
      pad: { current: null },
      sound: { current: null },
      share: { current: null },
      replay: { current: null },
    },
  ).current;
  const [volume, setVolume] = useState<number | null>(null);
  const [fps, setFps] = useState<string | null>(null);
  const [shareWhat, setShareWhat] = useState<ShareMode>("screen");
  const [inviting, setInviting] = useState(false);
  const [recordWhat, setRecordWhat] = useState<ShareMode>("screen");
  const hdr = useHdrInfo(gameId, g);
  const canFiles = connected && hasCap(prisma.caps, "files");
  const filesQuery = usePrismaFiles(canFiles);
  const fileActions = usePrismaFilesActions();
  const [filesDlgOpen, setFilesDlgOpen] = useState(false);
  const [filesBusy, setFilesBusy] = useState(false);

  const armed = invite?.state === "armed" || invite?.state === "creating";
  useEffect(() => setWaitingInvite(armed), [armed]);

  // Volume: vale ao soltar o controle (um pedido por arraste, não um por pixel).
  useEffect(() => {
    if (volume === null) return;
    const id = setTimeout(() => {
      void game({ volume }).then(() => setVolume((v) => (v === volume ? null : v)));
    }, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume]);

  if (!connected) return null;
  const has = (c: string) => hasCap(prisma.caps, c);
  // O motivo de as opções do jogo estarem desligadas; nada enquanto a primeira leitura não volta.
  const gameNote = !opts
    ? null
    : !has("options")
      ? t("prisma.needsUpdate")
      : !opts.exeKnown
        ? t("prisma.needsExe")
        : null;
  const gameOk = !!g;

  function fail(e: unknown) {
    toast.show(errorText(e), { tone: "error" });
  }
  function refresh() {
    void qc.invalidateQueries({ queryKey: keys.prismaOptions });
  }
  async function change(c: PrismaSet) {
    try {
      return await api.prismaSet(gameId, c);
    } catch (e) {
      fail(e);
      return null;
    } finally {
      refresh();
    }
  }
  const game = (value: GameOption) => change({ key: "game", value });
  function toggle(id: MenuId) {
    setMenu((m) => (m === id ? null : id));
    if (id === "share") setInviting(false);
    refresh();
  }

  const item = (id: MenuId, icon: ReactNode, label: string, body: ReactNode) => (
      <span className="chip-anchor" key={id}>
        <Button
          ref={anchors[id]}
          variant="outline"
          size="sm"
          className="prisma-btn"
          aria-expanded={menu === id}
          data-open={menu === id}
          onClick={() => toggle(id)}
        >
          {icon}
          {label}
          <motion.span
            className="prisma-chevron"
            animate={{ rotate: menu === id ? 180 : 0 }}
            transition={{ duration: DUR.fast, ease: EASE_SMOOTH }}
          >
            <ChevronIcon />
          </motion.span>
        </Button>
        <Popover
          open={menu === id}
          onClose={() => setMenu(null)}
          anchorRef={anchors[id]}
        >
          <div className="pmenu" role="region" aria-label={label}>
            {body}
          </div>
        </Popover>
      </span>
    );

  const meter = g?.meter ?? "off";
  const fpsLimit = g?.fpsLimit ?? "off";
  const fpsKind = typeof fpsLimit === "object" ? "manual" : fpsLimit;
  const fpsValue = typeof fpsLimit === "object" ? fpsLimit.manual : 60;
  function commitFps() {
    if (fps === null) return;
    const n = Math.round(Number(fps));
    setFps(null);
    if (Number.isFinite(n) && n >= FPS_MIN && n <= FPS_MAX)
      void game({ fps_limit: { manual: n } });
    else
      toast.show(t("prisma.fpsRange", { min: FPS_MIN, max: FPS_MAX }), {
        tone: "error",
      });
  }
  const autoHdr = autoHdrValue(g?.autoHdr ?? null);

  const meterBody = (
    <>
      <Gate ok={gameOk} note={gameNote}>
        <Switch
          on={meter !== "off"}
          label={t("prisma.meterOnLaunch")}
          disabled={!has("meter.on_launch")}
          onChange={(on) => void game({ meter: on ? "compact" : "off" })}
        />
        <Row label={t("prisma.meterMode")}>
          <Segmented<"compact" | "full">
            label={t("prisma.meterMode")}
            value={meter === "full" ? "full" : "compact"}
            options={[
              { value: "compact", label: t("prisma.compact") },
              { value: "full", label: t("prisma.full") },
            ]}
            onChange={(v) => has("meter.on_launch") && void game({ meter: v })}
          />
        </Row>
        <Row label={t("prisma.fpsLimit")}>
          <Segmented<"auto" | "manual" | "off">
            label={t("prisma.fpsLimit")}
            value={fpsKind}
            options={[
              { value: "auto", label: t("prisma.fpsAuto") },
              { value: "manual", label: t("prisma.fpsManual") },
              { value: "off", label: t("prisma.off") },
            ]}
            onChange={(v) =>
              has("meter.fps_limit") &&
              void game({
                fps_limit: v === "manual" ? { manual: fpsValue } : v,
              })
            }
          />
        </Row>
        {fpsKind === "manual" && (
          <Row label={t("prisma.fpsValue")} htmlFor={`${uid}-fps`}>
            <input
              id={`${uid}-fps`}
              className="field field-num"
              type="number"
              min={FPS_MIN}
              max={FPS_MAX}
              aria-label={t("prisma.fpsValue")}
              value={fps ?? String(fpsValue)}
              onChange={(e) => setFps(e.target.value)}
              onBlur={commitFps}
              onKeyDown={(e) => e.key === "Enter" && commitFps()}
            />
          </Row>
        )}
      </Gate>
      <Row label={t("prisma.power")} htmlFor={`${uid}-power`}>
        <select
          id={`${uid}-power`}
          className="field pmenu-select"
          aria-label={t("prisma.power")}
          disabled={!opts?.power}
          value={opts?.power?.fixed ?? ""}
          onChange={(e) =>
            void change({ key: "power_plan", value: e.target.value })
          }
        >
          {powerPlanOptions(opts?.power, t("prisma.powerAuto")).map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </Row>
    </>
  );

  const hdrBody = (
    <>
      <div className="pmenu-head">
        <h3 className="pmenu-title mono">{t("prisma.hdr.title")}</h3>
        {hdr.adjusted && <span className="pmenu-tag mono">{t("prisma.hdr.adjusted")}</span>}
      </div>
      <Gate ok={gameOk} note={gameNote}>
        <Switch
          on={!!g?.hdrOnLaunch}
          label={t("prisma.hdrOnLaunch")}
          disabled={!has("hdr.on_launch")}
          onChange={(on) => void game({ hdr_on_launch: on })}
        />
        <Row label={t("prisma.autoHdr")}>
          <Segmented<"on" | "off" | "windows">
            label={t("prisma.autoHdr")}
            value={autoHdr}
            options={autoHdrOptions(t)}
            onChange={(v) => has("hdr.auto") && void game({ auto_hdr: autoHdrParse(v) })}
          />
        </Row>
        {hdr.caps.mode && (
          <Row label={t("prisma.hdr.mode")} htmlFor={`${uid}-hdr-mode`}>
            <select
              id={`${uid}-hdr-mode`}
              className="field pmenu-select"
              aria-label={t("prisma.hdr.mode")}
              value={g?.hdrMode ?? "default"}
              onChange={(e) => void game({ hdr_mode: e.target.value as HdrMode })}
            >
              {hdrModes(hdr.caps.nvidia, g?.hdrMode ?? "default").map((m) => (
                <option key={m} value={m}>
                  {t(`prisma.hdr.modes.${m}`)}
                </option>
              ))}
            </select>
          </Row>
        )}
        {hdr.caps.native && (
          <Row label={t("prisma.hdr.native")}>
            <Segmented<"auto" | "on" | "off">
              label={t("prisma.hdr.native")}
              value={nativeValue(g?.nativeHdr ?? null)}
              options={nativeOptions(t)}
              onChange={(v) => void game({ native_hdr: nativeParse(v) })}
            />
          </Row>
        )}
      </Gate>
      <Row label={t(hdr.caps.native ? "prisma.hdr.wikiLabel" : "prisma.hdr.native")}>
        <span className="pmenu-value">{t(hdr.wiki)}</span>
      </Row>
      {(hdr.caps.shaders || hdr.caps.preset) && (
        <>
          <div className="pmenu-head">
            <h3 className="pmenu-title mono">{t("prisma.shaders.title")}</h3>
          </div>
          <Gate ok={gameOk} note={gameNote}>
            {hdr.caps.shaders && (
              <Switch
                on={!!g?.shaders}
                label={t("prisma.shaders.on")}
                onChange={(on) => void game({ shaders: on })}
              />
            )}
            {hdr.caps.preset && (
              <Row label={t("prisma.shaders.preset")} htmlFor={`${uid}-preset`}>
                <select
                  id={`${uid}-preset`}
                  className="field pmenu-select"
                  aria-label={t("prisma.shaders.preset")}
                  value={g?.shaderPreset ?? ""}
                  onChange={(e) => void game({ shader_preset: e.target.value })}
                >
                  {(g ? presetOptions(g, t("prisma.shaders.noPreset")) : []).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Row>
            )}
          </Gate>
        </>
      )}
      {!hdr.caps.any && <p className="pmenu-note">{t(hdr.canProfile ? "prisma.hdr.why" : "prisma.needsUpdate")}</p>}
      <Button
        size="sm"
        className="pmenu-action"
        disabled={!hdr.canProfile}
        onClick={() => {
          setMenu(null);
          api.prismaOpenPage("game_profile").catch(fail);
        }}
      >
        {t("prisma.hdr.adjust")}
      </Button>
    </>
  );

  const padBody = (
    <>
      <Row label={t("prisma.padProfile")} htmlFor={`${uid}-pad`}>
        <select
          id={`${uid}-pad`}
          className="field pmenu-select"
          aria-label={t("prisma.padProfile")}
          disabled={!opts?.pad?.mapping}
          value={opts?.pad?.active ?? ""}
          onChange={(e) => {
            if (!opts?.pad?.mapping || !e.target.value) return;
            void change({ key: "pad_profile", value: e.target.value });
          }}
        >
          {padProfileOptions(opts?.pad, t("prisma.padNone")).map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </Row>
      <Button
        size="sm"
        className="pmenu-action"
        disabled={!has("page.controllers")}
        onClick={() => {
          setMenu(null);
          api.prismaOpenPage("controllers").catch(fail);
        }}
      >
        {t("prisma.padNew")}
      </Button>
    </>
  );

  const device = (kind: "in" | "out") => {
    const list = (kind === "in" ? g?.audioIn : g?.audioOut) ?? [];
    const label = t(kind === "in" ? "prisma.input" : "prisma.output");
    const id = `${uid}-audio-${kind}`;
    return (
      <Row label={label} htmlFor={id}>
        <select
          id={id}
          className="field pmenu-select"
          aria-label={label}
          disabled={!has("sound.devices")}
          value={(kind === "in" ? g?.audioInId : g?.audioOutId) ?? ""}
          onChange={(e) =>
            void game(
              kind === "in"
                ? { audio_in: e.target.value }
                : { audio_out: e.target.value },
            )
          }
        >
          {deviceOptions(list, t("prisma.deviceDefault"), (kind === "in" ? g?.audioInId : g?.audioOutId) ?? "").map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </select>
      </Row>
    );
  };

  const fixedVolume = g?.volume != null;
  const soundBody = (
    <Gate ok={gameOk} note={gameNote}>
      <Switch
        on={fixedVolume}
        label={t("prisma.gameVolume")}
        disabled={!has("sound.game_volume")}
        onChange={(on) => void game({ volume: on ? 100 : null })}
      />
      <Row label={t("prisma.volume")} htmlFor={`${uid}-vol`}>
        <input
          id={`${uid}-vol`}
          type="range"
          className="pmenu-range"
          min={0}
          max={100}
          step={1}
          aria-label={t("prisma.volume")}
          disabled={!has("sound.game_volume") || !fixedVolume}
          value={volume ?? g?.volume ?? 100}
          onChange={(e) => setVolume(Number(e.target.value))}
        />
      </Row>
      {device("out")}
      {device("in")}
      <Row label={t("prisma.soundEq")} htmlFor={`${uid}-eq`}>
        <select
          id={`${uid}-eq`}
          className="field pmenu-select"
          aria-label={t("prisma.soundEq")}
          disabled={!has("sound.eq")}
          value={g?.eqProfile ?? ""}
          onChange={(e) => void game({ eq_profile: e.target.value })}
        >
          {eqOptions(g, t("prisma.eqDefault")).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </Row>
    </Gate>
  );

  // "Só o jogo": o Prisma espera o jogo abrir e cria o convite da janela dele.
  const gameInvite = invite && (
    <div className="invite-panel">
      {invite.state === "ready" ? (
        <>
          <CopyRow label={t("invite.code")} value={invite.code} />
          <CopyRow label={t("invite.link")} value={invite.link} />
        </>
      ) : invite.state === "failed" ? (
        <p className="pmenu-note pmenu-error" role="alert">
          {invite.reason}
        </p>
      ) : (
        <p className="pmenu-note mono" role="status">
          {t(
            invite.state === "armed"
              ? "prisma.inviteArmed"
              : "prisma.inviteCreating",
          )}
        </p>
      )}
      {invite.state !== "ready" && (
        <Button
          size="sm"
          className="pmenu-action"
          onClick={() => void change({ key: "invite_cancel" })}
        >
          {t("prisma.inviteCancel")}
        </Button>
      )}
    </div>
  );
  const filesData = filesQuery.data;
  const filesActiveTx = filesData ? activeTransfersOf(filesData) : [];
  const filesOnlinePeers = filesData ? onlinePeersCount(filesData) : 0;

  async function openFiles() {
    setMenu(null);
    try {
      const st = await socialStatus();
      if (st.enabled) {
        await socialOpenFriends("files");
        return;
      }
    } catch {
      // Fallback para o diálogo compacto local quando Social não está ativo ou indisponível.
    }
    setFilesDlgOpen(true);
  }

  async function quickSendFile() {
    setFilesBusy(true);
    try {
      const picked = await api.pickFiles();
      if (!picked.length) return;
      await fileActions.add(picked);
      toast.show(t("prisma.files.added"));
    } catch (e) {
      fail(e);
    } finally {
      setFilesBusy(false);
    }
  }

  const shareGame = shareWhat === "game";
  const shareBody = (
    <>
      <Row label={t("prisma.shareWhat")}>
        <Segmented<ShareMode>
          label={t("prisma.shareWhat")}
          value={shareWhat}
          options={replayTargetOptions(t)}
          onChange={(v) => {
            setShareWhat(v);
            setInviting(false);
          }}
        />
      </Row>
      {shareGame && gameNote && <p className="pmenu-note">{gameNote}</p>}
      {shareGame && invite ? (
        gameInvite
      ) : inviting && !shareGame ? (
        <InvitePanel />
      ) : (
        <Button
          size="sm"
          className="pmenu-action"
          disabled={
            shareGame
              ? !has("share.invite_game") || !gameOk
              : !has("share_invite")
          }
          onClick={() =>
            shareGame
              ? void change({ key: "invite_for_game" })
              : setInviting(true)
          }
        >
          {t("prisma.invite")}
        </Button>
      )}
      {has("files") && (
        <>
          <div className="pmenu-head">
            <h4 className="pmenu-title">{t("prisma.files.title")}</h4>
            <span className="pmenu-tag">
              {t(filesData?.active ? "prisma.files.on" : "prisma.files.off")}
            </span>
          </div>
          {filesData && (
            <p className="pmenu-note">
              {t("prisma.files.onlinePeers", { count: filesOnlinePeers })}
              {filesActiveTx.length > 0 && ` · ${t("prisma.files.activeCount", { count: filesActiveTx.length })}`}
            </p>
          )}
          <div className="pmenu-files-acts">
            <Button
              size="sm"
              variant="outline"
              disabled={filesBusy}
              onClick={() => void quickSendFile()}
            >
              {t("prisma.files.sendInSession")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void openFiles()}
            >
              {t("prisma.files.openPanel")}
            </Button>
          </div>
        </>
      )}
    </>
  );

  const replay = g?.replay;
  const setReplay = (patch: Partial<NonNullable<typeof replay>>) =>
    replay &&
    has("replay.options") &&
    void game({ replay: { ...replay, ...patch } });
  const { recording, target: recTarget, sendTarget: sendRecTarget, canRecord } = recordingState(
    prisma.caps,
    opts,
    g,
    recordWhat,
  );
  const replayBody = (
    <>
      <Gate ok={gameOk} note={gameNote}>
        <Switch
          on={!!replay?.on}
          label={t("prisma.replayOn")}
          disabled={!has("replay.options")}
          onChange={(on) => setReplay({ on })}
        />
        <Row label={t("prisma.replayLength")}>
          <Segmented<string>
            label={t("prisma.replayLength")}
            value={String(replay?.secs ?? 30)}
            options={replaySecsOptions(t, replay?.secs)}
            onChange={(v) => setReplay({ secs: Number(v) })}
          />
        </Row>
        <Row label={t("prisma.replayTarget")}>
          <Segmented<ShareMode>
            label={t("prisma.replayTarget")}
            value={replay?.target ?? "screen"}
            options={replayTargetOptions(t)}
            onChange={(target) => setReplay({ target })}
          />
        </Row>
        <Row label={t("prisma.resolution")} htmlFor={`${uid}-res`}>
          <select
            id={`${uid}-res`}
            className="field pmenu-select"
            aria-label={t("prisma.resolution")}
            disabled={!has("replay.options")}
            value={replay?.resolution ?? "native"}
            onChange={(e) =>
              setReplay({ resolution: e.target.value as ReplayResolution })
            }
          >
            {replayResolutionOptions(t).map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </Row>
        <Row label={t("prisma.range")}>
          <Segmented<"hdr" | "sdr">
            label={t("prisma.range")}
            value={replay?.hdr ? "hdr" : "sdr"}
            options={replayRangeOptions()}
            onChange={(v) => setReplay({ hdr: v === "hdr" })}
          />
        </Row>
      </Gate>
      <Button
        size="sm"
        className="pmenu-action"
        disabled={!has("save_replay")}
        onClick={() =>
          api
            .prismaSaveReplay()
            .then(() => toast.show(t("prisma.replaySaved")))
            .catch(fail)
        }
      >
        {t("prisma.saveReplay")}
      </Button>
      <Row label={t("prisma.record")}>
        <Segmented<ShareMode>
          label={t("prisma.record")}
          value={recTarget}
          options={replayTargetOptions(t)}
          onChange={(v) => !recording && setRecordWhat(v)}
        />
      </Row>
      <Button
        size="sm"
        className="pmenu-action"
        disabled={!canRecord}
        onClick={() => void change({ key: "record", value: sendRecTarget })}
      >
        {t(recording ? "prisma.recordStop" : "prisma.recordStart")}
      </Button>
      {!recording && recTarget === "game" && !opts?.gameRunning && (
        <p className="pmenu-note">{t("prisma.needsGame")}</p>
      )}
    </>
  );

  return (
    <>
      <div className="prisma-bar" data-testid="prisma-bar">
        <span className="prisma-bar-title mono">
          {t("prisma.bar")} <span className="dot-on" aria-hidden />
        </span>
        {item("meter", <MeterIcon />, t("prisma.meter"), meterBody)}
        {item("hdr", <HdrIcon />, t("prisma.hdr"), hdrBody)}
        {item("pad", <PadIcon />, t("prisma.pad"), padBody)}
        {item("sound", <SoundIcon />, t("prisma.sound"), soundBody)}
        {item("share", <ShareIcon />, t("prisma.share"), shareBody)}
        {item("replay", <ReplayIcon />, t("prisma.replay"), replayBody)}
        {has("files") && (filesActiveTx.length > 0 || filesOnlinePeers > 0) && (
          <Button
            variant="outline"
            size="sm"
            className="prisma-btn"
            data-testid="prisma-files-shortcut"
            onClick={() => void openFiles()}
          >
            <FilesIcon />
            {t("prisma.files.openPanel")}
            {filesActiveTx.length > 0 && <span className="prisma-files-count mono">{filesActiveTx.length}</span>}
          </Button>
        )}
        <Switch
          className="prisma-btn prisma-switch"
          icon={<FullscreenIcon />}
          on={!!g?.fullscreenizer}
          label={t("prisma.fullscreen")}
          disabled={!gameOk || !has("fullscreenizer")}
          onChange={(on) => void game({ fullscreenizer: on })}
        />
        <Switch
          className="prisma-btn prisma-switch"
          icon={<BoltIcon />}
          on={!!g?.optimize}
          label={t("prisma.optimize")}
          disabled={!gameOk || !has("optimize")}
          onChange={(on) => void game({ optimize: on })}
        />
        {opts && has("options") && !opts.exeKnown && (
          <EnableGame gameId={gameId} onDone={refresh} />
        )}
      </div>
      {filesDlgOpen && (
        <DialogFrame
          className="pf-dialog"
          title={t("prisma.files.title")}
          testId="prisma-files-dialog"
          onClose={() => setFilesDlgOpen(false)}
        >
          <PrismaFilesPanel compact />
        </DialogFrame>
      )}
    </>
  );
}
