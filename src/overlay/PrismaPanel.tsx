import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { usePrisma, usePrismaOptions } from "../data/queries";
import type { GameOption, HdrMode, PrismaSet, ReplayResolution, ShareMode } from "../data/types";
import { EnableGame, REPLAY_SECS, RESOLUTIONS, useHdrInfo } from "../desktop/game/PrismaBar";
import { eqOptions, hdrModes, nativeOptions, nativeParse, nativeValue, presetOptions } from "../desktop/game/hdrShaders";
import Button from "../ui/Button";
import { useControllerToggles } from "../ui/ControllersHud";
import { ChevronLeftIcon, ChevronRightIcon } from "../ui/icons";
import { useToast } from "../ui/Toast";
import { FPS_STEPS } from "./HomePanel";
import { PadSelect } from "./PadSelect";


function Card({ n, title, wide, children }: { n: string; title: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={`ovp-card${wide ? " wide" : ""}`} aria-label={title}>
      <h3 className="ovp-lbl">
        <b>{n}</b>
        {title}
      </h3>
      <div className="ovp-rows">{children}</div>
    </section>
  );
}

function SwitchRow({
  label,
  tag,
  on,
  disabled,
  onChange,
}: {
  label: string;
  tag?: ReactNode;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Button
      role="switch"
      className="ovp-row"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
    >
      <span className="ovp-t">
        {label}
        {tag}
      </span>
      <span className="ovp-sw" aria-hidden />
    </Button>
  );
}

/** Linha só de leitura: o que o launcher sabe mas não muda daqui. O foco passa direto. */
function InfoRow({ label, tag, value }: { label: string; tag?: ReactNode; value: string }) {
  return (
    <div className="ovp-row ovp-info">
      <span className="ovp-t">
        {label}
        {tag}
      </span>
      <span className="ovp-info-v">{value}</span>
    </div>
  );
}

/** ‹ n ›: o direcional (evento `adjust` de `nudge`) ou o clique andam pela lista; vale após uma pausa. */
function StepRow({
  label,
  tag,
  value,
  steps,
  disabled,
  onChange,
}: {
  label: string;
  tag?: ReactNode;
  value: number;
  steps: number[];
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const cur = draft ?? value;
  const list = [...new Set([...steps, value])].sort((a, b) => a - b);
  const move = (d: number) => {
    const i = list.indexOf(cur);
    setDraft(list[Math.min(list.length - 1, Math.max(0, i + d))]);
  };
  const moveRef = useRef(move);
  moveRef.current = move;

  useEffect(() => {
    const node = el.current;
    const on = (e: Event) => moveRef.current((e as CustomEvent<number>).detail);
    node?.addEventListener("adjust", on);
    return () => node?.removeEventListener("adjust", on);
  }, []);
  useEffect(() => {
    if (draft === null) return;
    const id = setTimeout(() => {
      if (draft !== value) onChange(draft);
      setDraft(null);
    }, 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  return (
    <div
      ref={el}
      className="ovp-row"
      role="spinbutton"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuenow={cur}
      aria-disabled={disabled || undefined}
      data-adjust=""
      data-dim={disabled || undefined}
    >
      <span className="ovp-t">
        {label}
        {tag}
      </span>
      <span className="ovp-step">
        <i onClick={() => !disabled && move(-1)}>
          <ChevronLeftIcon />
        </i>
        {cur}
        <i onClick={() => !disabled && move(1)}>
          <ChevronRightIcon />
        </i>
      </span>
    </div>
  );
}

/**
 * Aba Prisma do overlay: as opções do jogo em cartões, uma por linha, prontas para o controle.
 * AGORA vale com o jogo aberto; AO ABRIR, na próxima vez que ele abrir.
 */
export function PrismaPanel({ gameId }: { gameId: number }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const prisma = usePrisma().data;
  const connected = !!prisma?.connected;
  const opts = usePrismaOptions(gameId, connected, true).data;
  const g = opts?.game ?? null;
  const hdr = useHdrInfo(gameId, g);
  const padCtl = useControllerToggles(prisma?.caps ?? [], connected, gameId);
  const pad = padCtl.pad ?? opts?.pad ?? null;
  const [volume, setVolume] = useState<number | null>(null);

  useEffect(() => {
    if (volume === null) return;
    const id = setTimeout(() => void game({ volume }).then(() => setVolume((v) => (v === volume ? null : v))), 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume]);

  if (!connected) return null;
  const has = (c: string) => prisma.caps.includes(c);
  const gameNote = !opts ? null : !has("options") ? t("prisma.needsUpdate") : !opts.exeKnown ? t("prisma.needsExe") : null;
  const off = !g;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.prismaOptions });
    void qc.invalidateQueries({ queryKey: keys.prismaControllers });
  };
  async function change(c: PrismaSet) {
    try {
      return await api.prismaSet(gameId, c);
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
      return null;
    } finally {
      refresh();
    }
  }
  const game = (value: GameOption) => change({ key: "game", value });

  const live = <span className="ovp-tag live">{t("overlay.tagLive")}</span>;
  const launch = <span className="ovp-tag">{t("overlay.tagLaunch")}</span>;

  const meter = g?.meter ?? "off";
  const fpsLimit = g?.fpsLimit ?? "off";
  const fpsKind = typeof fpsLimit === "object" ? "manual" : fpsLimit;
  const fpsValue = typeof fpsLimit === "object" ? fpsLimit.manual : 60;
  const autoHdr = g?.autoHdr == null ? "windows" : g.autoHdr ? "on" : "off";
  const device = (kind: "in" | "out") => (
    <PadSelect
      label={t(kind === "in" ? "prisma.input" : "prisma.output")}
      value={(kind === "in" ? g?.audioInId : g?.audioOutId) ?? ""}
      disabled={off || !has("sound.devices")}
      options={[
        { value: "", label: t("prisma.deviceDefault") },
        ...((kind === "in" ? g?.audioIn : g?.audioOut) ?? []).map((d) => ({ value: d.id, label: d.name })),
      ]}
      onChange={(v) => void game(kind === "in" ? { audio_in: v } : { audio_out: v })}
    />
  );
  const fixedVolume = g?.volume != null;
  const replay = g?.replay;
  const setReplay = (patch: Partial<NonNullable<typeof replay>>) =>
    replay && has("replay.options") && void game({ replay: { ...replay, ...patch } });
  const noReplay = off || !has("replay.options");

  return (
    <div className="ovp" data-testid="prisma-panel">
      {gameNote && <p className="ov-note ovp-wide">{gameNote}</p>}
      {opts && has("options") && !opts.exeKnown && (
        <div className="ovp-wide">
          <EnableGame gameId={gameId} onDone={refresh} />
        </div>
      )}
      <Card n="01" title={t("overlay.secPerf")}>
        <PadSelect
          label={t("overlay.meter")}
          tag={live}
          value={meter}
          disabled={off || !has("meter.on_launch")}
          options={[
            { value: "off", label: t("prisma.off") },
            { value: "compact", label: t("prisma.compact") },
            { value: "full", label: t("prisma.full") },
          ]}
          onChange={(v) => void game({ meter: v })}
        />
        <PadSelect
          label={t("prisma.fpsLimit")}
          tag={live}
          value={fpsKind}
          disabled={off || !has("meter.fps_limit")}
          options={[
            { value: "off", label: t("prisma.off") },
            { value: "auto", label: t("prisma.fpsAuto") },
            { value: "manual", label: t("prisma.fpsManual") },
          ]}
          onChange={(v) => void game({ fps_limit: v === "manual" ? { manual: fpsValue } : v })}
        />
        <StepRow
          label={t("overlay.fpsMax")}
          tag={live}
          value={fpsValue}
          steps={FPS_STEPS}
          disabled={off || fpsKind !== "manual" || !has("meter.fps_limit")}
          onChange={(n) => void game({ fps_limit: { manual: n } })}
        />
        <PadSelect
          label={t("prisma.power")}
          tag={live}
          value={opts?.power?.fixed ?? ""}
          disabled={!opts?.power}
          options={[
            { value: "", label: t("prisma.powerAuto") },
            ...(opts?.power?.plans ?? []).map((p) => ({ value: p.id, label: p.name })),
          ]}
          onChange={(v) => void change({ key: "power_plan", value: v })}
        />
      </Card>

      <Card n="02" title={t("overlay.soundCard")}>
        <SwitchRow
          label={t("prisma.gameVolume")}
          on={fixedVolume}
          disabled={off || !has("sound.game_volume")}
          onChange={(on) => void game({ volume: on ? 100 : null })}
        />
        <div className="ovp-row" data-dim={!fixedVolume || undefined}>
          <span className="ovp-t">{t("prisma.volume")}</span>
          <input
            type="range"
            className="ovp-range"
            min={0}
            max={100}
            step={5}
            aria-label={t("prisma.volume")}
            disabled={off || !has("sound.game_volume") || !fixedVolume}
            value={volume ?? g?.volume ?? 100}
            style={{ ["--v" as string]: `${volume ?? g?.volume ?? 100}%` }}
            onChange={(e) => setVolume(Number(e.target.value))}
          />
          <span className="ovp-num">{volume ?? g?.volume ?? 100}</span>
        </div>
        {device("out")}
        {device("in")}
        <PadSelect
          label={t("prisma.soundEq")}
          value={g?.eqProfile ?? ""}
          disabled={off || !has("sound.eq")}
          options={eqOptions(g, t("prisma.eqDefault"))}
          onChange={(v) => void game({ eq_profile: v })}
        />
      </Card>

      {/* O HDR só entra quando o jogo abre de novo; os shaders mudam com ele aberto. Fecha a 1ª fileira; o
          Imagem e o Replay (duas colunas) fecham a 2ª, sem buraco. */}
      <Card n="03" title={t("overlay.secHdr")}>
        <SwitchRow
          label={t("prisma.hdrOnLaunch")}
          tag={launch}
          on={!!g?.hdrOnLaunch}
          disabled={off || !has("hdr.on_launch")}
          onChange={(on) => void game({ hdr_on_launch: on })}
        />
        <PadSelect
          label={t("prisma.autoHdr")}
          tag={launch}
          value={autoHdr}
          disabled={off || !has("hdr.auto")}
          options={[
            { value: "on", label: t("prisma.on") },
            { value: "off", label: t("prisma.off") },
            { value: "windows", label: t("prisma.autoHdrWindows") },
          ]}
          onChange={(v) => void game({ auto_hdr: v === "windows" ? null : v === "on" })}
        />
        {hdr.caps.mode && (
          <PadSelect<HdrMode>
            label={t("prisma.hdr.mode")}
            tag={launch}
            value={g?.hdrMode ?? "default"}
            disabled={off}
            options={hdrModes(hdr.caps.nvidia, g?.hdrMode ?? "default").map((m) => ({ value: m, label: t(`prisma.hdr.modes.${m}`) }))}
            onChange={(m) => void game({ hdr_mode: m })}
          />
        )}
        {hdr.caps.native && (
          <PadSelect
            label={t("prisma.hdr.native")}
            tag={launch}
            value={nativeValue(g?.nativeHdr ?? null)}
            disabled={off}
            options={nativeOptions(t)}
            onChange={(v) => void game({ native_hdr: nativeParse(v) })}
          />
        )}
        <InfoRow label={t(hdr.caps.native ? "prisma.hdr.wikiLabel" : "prisma.hdr.native")} value={t(hdr.wiki)} />
        {hdr.caps.shaders && (
          <SwitchRow
            label={t("overlay.shaders")}
            tag={live}
            on={!!g?.shaders}
            disabled={off}
            onChange={(on) => void game({ shaders: on })}
          />
        )}
        {hdr.caps.preset && (
          <PadSelect
            label={t("prisma.shaders.preset")}
            tag={live}
            value={g?.shaderPreset ?? ""}
            disabled={off}
            options={presetOptions(g ?? { shaderPreset: "", shaderPresets: [] }, t("prisma.shaders.noPreset"))}
            onChange={(v) => void game({ shader_preset: v })}
          />
        )}
        <Button
          className="ovp-row"
          disabled={!hdr.canProfile}
          onClick={() => void api.prismaOpenPage("game_profile").catch((e) => toast.show(errorText(e), { tone: "error" }))}
        >
          <span className="ovp-t">{t("prisma.hdr.adjust")}</span>
          <ChevronRightIcon />
        </Button>
        {!hdr.caps.any && <p className="ovp-legend ovp-why">{t(hdr.canProfile ? "prisma.hdr.why" : "prisma.needsUpdate")}</p>}
      </Card>

      <Card n="04" title={t("overlay.secImage")}>
        <SwitchRow
          label="Fullscreenizer"
          tag={live}
          on={!!g?.fullscreenizer}
          disabled={off || !has("fullscreenizer")}
          onChange={(on) => void game({ fullscreenizer: on })}
        />
        <SwitchRow
          label={t("overlay.optimize")}
          tag={launch}
          on={!!g?.optimize}
          disabled={off || !has("optimize")}
          onChange={(on) => void game({ optimize: on })}
        />
        <PadSelect
          label={t("overlay.padProfile")}
          value={pad?.active ?? ""}
          disabled={!pad}
          options={[
            ...(pad?.active === "" ? [{ value: "", label: t("prisma.padNone") }] : []),
            ...(pad?.profiles ?? []).map((p) => ({ value: p, label: p })),
          ]}
          onChange={(v) => void change({ key: "pad_profile", value: v })}
        />
        {padCtl.canMap && (
          <>
            <SwitchRow
              label={t("prisma.padMap")}
              on={!!pad?.mapping}
              disabled={!pad}
              onChange={(on) => void padCtl.apply({ key: "pad_map", value: on })}
            />
            <SwitchRow
              label={t("prisma.padStop")}
              on={!!pad?.stopped}
              disabled={!pad?.mapping}
              onChange={(on) => void padCtl.apply({ key: "pad_stop", value: on })}
            />
          </>
        )}
        {padCtl.canBridge && (
          <Button
            className="ovp-row"
            onClick={() =>
              void padCtl.apply({
                key: "pad_bridge",
                value: padCtl.bridgeOn == null ? null : !padCtl.bridgeOn,
              })
            }
          >
            <span className="ovp-t">{t("prisma.padBridge")}</span>
            <span className="ovp-info-v">
              {padCtl.bridgeOn == null ? t("prisma.toggle") : t(padCtl.bridgeOn ? "prisma.on" : "prisma.off")}
            </span>
          </Button>
        )}
        {padCtl.canKeyboard && (
          <Button
            className="ovp-row"
            onClick={() =>
              void padCtl.apply({
                key: "keyboard",
                value: padCtl.kbOn == null ? null : !padCtl.kbOn,
              })
            }
          >
            <span className="ovp-t">{t("prisma.keyboard")}</span>
            <span className="ovp-info-v">
              {padCtl.kbOn == null ? t("prisma.toggle") : t(padCtl.kbOn ? "prisma.on" : "prisma.off")}
            </span>
          </Button>
        )}
      </Card>

      <Card n="05" title={t("overlay.secReplay")} wide>
        <SwitchRow
          label={t("prisma.replayOn")}
          on={!!replay?.on}
          disabled={noReplay}
          onChange={(on) => setReplay({ on })}
        />
        <PadSelect
          label={t("prisma.replayLength")}
          value={String(replay?.secs ?? 30)}
          disabled={noReplay}
          options={REPLAY_SECS.map((s) => ({ value: String(s), label: t("prisma.secs", { n: s }) }))}
          onChange={(v) => setReplay({ secs: Number(v) })}
        />
        <PadSelect<ShareMode>
          label={t("prisma.replayTarget")}
          value={replay?.target ?? "screen"}
          disabled={noReplay}
          options={[
            { value: "screen", label: t("prisma.shareScreen") },
            { value: "game", label: t("prisma.shareGame") },
          ]}
          onChange={(target) => setReplay({ target })}
        />
        <PadSelect<ReplayResolution>
          label={t("prisma.resolution")}
          value={replay?.resolution ?? "native"}
          disabled={noReplay}
          options={RESOLUTIONS.map((r) => ({ value: r, label: r === "native" ? t("prisma.native") : r }))}
          onChange={(resolution) => setReplay({ resolution })}
        />
        <PadSelect
          label={t("prisma.range")}
          value={replay?.hdr ? "hdr" : "sdr"}
          disabled={noReplay}
          options={[
            { value: "hdr", label: "HDR" },
            { value: "sdr", label: "SDR" },
          ]}
          onChange={(v) => setReplay({ hdr: v === "hdr" })}
        />
      </Card>
      <p className="ovp-legend ovp-wide">{t("overlay.tagLegend")}</p>
    </div>
  );
}
