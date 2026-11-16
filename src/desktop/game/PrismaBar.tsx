import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { usePrisma, usePrismaOptions, useSetSetting, useSetting } from "../../data/queries";
import type { MeterView, PrismaSet } from "../../data/types";
import {
  BoltIcon,
  ChevronIcon,
  FullscreenIcon,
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
import InvitePanel from "./InvitePanel";
import "../../ui/fields.css";

type MenuId = "meter" | "pad" | "sound" | "share" | "replay";

/** Modo do medidor quando ligado. shortcut: o Prisma 1.0 não conta o estado do medidor; fica o último escolhido aqui. */
const METER_KEY = "ui.prisma_meter";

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
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      className={className}
      onClick={() => onChange(!on)}
    >
      {icon}
      <span className="pswitch-label">{label}</span>
      <span className="pswitch-knob" aria-hidden />
    </button>
  );
}

/** Linha de um menu: rótulo à esquerda, controle à direita. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pmenu-row">
      <span className="pmenu-label mono">{label}</span>
      {children}
    </div>
  );
}

/** Controles que esperam uma versão nova do Prisma: aparecem, mas desligados e com o aviso. */
function Later({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <fieldset className="pmenu-later" disabled title={t("prisma.needsUpdate")}>
      {children}
      <p className="pmenu-note">{t("prisma.needsUpdate")}</p>
    </fieldset>
  );
}

/**
 * Barra do Prisma: só conectado. Sete itens na ordem pedida; os cinco primeiros abrem um menu logo
 * abaixo deles com os ajustes, os dois últimos são chaves. O que este Prisma não anuncia fica
 * desligado no menu, com o aviso de que precisa de uma versão nova.
 */
export default function PrismaBar() {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const prisma = usePrisma().data;
  const connected = !!prisma?.connected;
  const opts = usePrismaOptions(connected).data;
  const [menu, setMenu] = useState<MenuId | null>(null);
  const anchors = useRef<Record<MenuId, { current: HTMLButtonElement | null }>>({
    meter: { current: null },
    pad: { current: null },
    sound: { current: null },
    share: { current: null },
    replay: { current: null },
  }).current;
  const meterMode = (useSetting(METER_KEY, "off").value ?? "off") as MeterView;
  const { mutate: saveSetting } = useSetSetting();
  const [hdr, setHdr] = useState(false);
  const [full, setFull] = useState(false);
  const [volume, setVolume] = useState<number | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [inviting, setInviting] = useState(false);

  // Volume: vale ao soltar o controle (um pedido por arraste, não um por pixel).
  useEffect(() => {
    if (pending === null) return;
    const id = setTimeout(() => {
      change({ key: "volume", value: pending }).then((r) => r?.level != null && setVolume(r.level));
      setPending(null);
    }, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  if (!connected) return null;
  const has = (c: string) => prisma.caps.includes(c);
  const game = !!opts?.gameRunning;

  function fail(e: unknown) {
    toast.show(errorText(e), { tone: "error" });
  }
  async function change(c: PrismaSet) {
    try {
      return await api.prismaSet(c);
    } catch (e) {
      fail(e);
      return null;
    }
  }
  function refresh() {
    void qc.invalidateQueries({ queryKey: keys.prismaOptions });
  }
  function toggle(id: MenuId) {
    setMenu((m) => (m === id ? null : id));
    if (id === "share") setInviting(false);
    refresh();
  }

  function setMeter(view: MeterView) {
    saveSetting({ key: METER_KEY, value: view });
    void change({ key: "meter_view", value: view });
  }

  const item = (id: MenuId, icon: ReactNode, label: string, body: ReactNode) => (
    <span className="chip-anchor" key={id}>
      <button
        ref={anchors[id]}
        type="button"
        className="prisma-btn"
        aria-expanded={menu === id}
        aria-haspopup="dialog"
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
      </button>
      <Popover
        open={menu === id}
        onClose={() => setMenu(null)}
        anchorRef={anchors[id]}
      >
        <div className="pmenu" role="dialog" aria-label={label}>
          {body}
        </div>
      </Popover>
    </span>
  );

  const meterOn = meterMode !== "off";
  const meterBody = (
    <>
      <Switch
        on={meterOn}
        label={t("prisma.meterOn")}
        disabled={!opts?.meterView}
        onChange={(on) => setMeter(on ? "compact" : "off")}
      />
      <Row label={t("prisma.meterMode")}>
        <Segmented<"compact" | "full">
          label={t("prisma.meterMode")}
          value={meterMode === "full" ? "full" : "compact"}
          options={[
            { value: "compact", label: t("prisma.compact") },
            { value: "full", label: t("prisma.full") },
          ]}
          onChange={(v) => opts?.meterView && setMeter(v)}
        />
      </Row>
      <Switch
        on={hdr}
        label="HDR"
        disabled={!opts?.hdr}
        onChange={(on) => {
          setHdr(on);
          void change({ key: "hdr", value: on }).then((r) => setHdr(r?.on ?? (r ? on : !on)));
        }}
      />
      <Row label={t("prisma.power")}>
        <select
          className="field pmenu-select"
          aria-label={t("prisma.power")}
          disabled={!opts?.power}
          value={opts?.power?.fixed ?? ""}
          onChange={(e) => void change({ key: "power_plan", value: e.target.value }).then(refresh)}
        >
          <option value="">{t("prisma.powerAuto")}</option>
          {opts?.power?.plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Row>
      <Later>
        <Row label={t("prisma.fpsLimit")}>
          <Segmented<"auto" | "manual" | "off">
            label={t("prisma.fpsLimit")}
            value="off"
            options={[
              { value: "auto", label: t("prisma.fpsAuto") },
              { value: "manual", label: t("prisma.fpsManual") },
              { value: "off", label: t("prisma.off") },
            ]}
            onChange={() => {}}
          />
        </Row>
        <Row label={t("prisma.fpsValue")}>
          <input className="field field-num" type="number" min={20} max={500} placeholder="60" aria-label={t("prisma.fpsValue")} />
        </Row>
        <Switch on={false} label="Auto HDR" disabled onChange={() => {}} />
      </Later>
    </>
  );

  const padBody = (
    <>
      <Row label={t("prisma.padProfile")}>
        <select
          className="field pmenu-select"
          aria-label={t("prisma.padProfile")}
          disabled={!opts?.pad}
          value={opts?.pad?.active ?? ""}
          onChange={(e) => void change({ key: "pad_profile", value: e.target.value }).then(refresh)}
        >
          {opts?.pad?.active === "" && <option value="">{t("prisma.padNone")}</option>}
          {opts?.pad?.profiles.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </Row>
      <button
        type="button"
        className="pmenu-action"
        disabled={!has("page.controllers")}
        onClick={() => {
          setMenu(null);
          api.prismaOpenPage("controllers").catch(fail);
        }}
      >
        {t("prisma.padNew")}
      </button>
    </>
  );

  const soundBody = (
    <>
      <Row label={t("prisma.volume")}>
        <input
          type="range"
          className="pmenu-range"
          min={0}
          max={100}
          step={1}
          aria-label={t("prisma.volume")}
          disabled={!opts?.volume || !game}
          value={pending ?? volume ?? 100}
          onChange={(e) => setPending(Number(e.target.value))}
        />
      </Row>
      {opts?.volume && !game && <p className="pmenu-note">{t("prisma.needsGame")}</p>}
      <Later>
        <Row label={t("prisma.input")}>
          <select className="field pmenu-select" aria-label={t("prisma.input")}>
            <option>{t("prisma.deviceDefault")}</option>
          </select>
        </Row>
        <Row label={t("prisma.output")}>
          <select className="field pmenu-select" aria-label={t("prisma.output")}>
            <option>{t("prisma.deviceDefault")}</option>
          </select>
        </Row>
      </Later>
    </>
  );

  const shareBody = (
    <>
      <Later>
        <Row label={t("prisma.shareWhat")}>
          <Segmented<"screen" | "game">
            label={t("prisma.shareWhat")}
            value="screen"
            options={[
              { value: "screen", label: t("prisma.shareScreen") },
              { value: "game", label: t("prisma.shareGame") },
            ]}
            onChange={() => {}}
          />
        </Row>
      </Later>
      {inviting ? (
        <InvitePanel />
      ) : (
        <button
          type="button"
          className="pmenu-action"
          disabled={!has("share_invite")}
          onClick={() => setInviting(true)}
        >
          {t("prisma.invite")}
        </button>
      )}
    </>
  );

  const replayBody = (
    <>
      <Later>
        <Row label={t("prisma.resolution")}>
          <select className="field pmenu-select" aria-label={t("prisma.resolution")}>
            <option>1080p</option>
            <option>1440p</option>
            <option>4K</option>
          </select>
        </Row>
        <Row label={t("prisma.range")}>
          <Segmented<"hdr" | "sdr">
            label={t("prisma.range")}
            value="sdr"
            options={[
              { value: "hdr", label: "HDR" },
              { value: "sdr", label: "SDR" },
            ]}
            onChange={() => {}}
          />
        </Row>
        <Row label={t("prisma.replayMode")}>
          <Segmented<"timed" | "continuous">
            label={t("prisma.replayMode")}
            value="continuous"
            options={[
              { value: "timed", label: t("prisma.replayTimed") },
              { value: "continuous", label: t("prisma.replayContinuous") },
            ]}
            onChange={() => {}}
          />
        </Row>
      </Later>
      <button
        type="button"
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
      </button>
    </>
  );

  return (
    <div className="prisma-bar" data-testid="prisma-bar">
      <span className="prisma-bar-title mono">
        {t("prisma.bar")} <span className="dot-on">●</span>
      </span>
      {item("meter", <MeterIcon />, t("prisma.meter"), meterBody)}
      {item("pad", <PadIcon />, t("prisma.pad"), padBody)}
      {item("sound", <SoundIcon />, t("prisma.sound"), soundBody)}
      {item("share", <ShareIcon />, t("prisma.share"), shareBody)}
      {item("replay", <ReplayIcon />, t("prisma.replay"), replayBody)}
      <Switch
        className="prisma-btn prisma-switch"
        icon={<FullscreenIcon />}
        on={full}
        label={t("prisma.fullscreen")}
        disabled={!opts?.fullscreen || !game}
        onChange={(on) => {
          void change({ key: "fullscreen" }).then((r) => r && setFull(r.on ?? on));
        }}
      />
      <Switch
        className="prisma-btn prisma-switch"
        icon={<BoltIcon />}
        on={false}
        label={t("prisma.optimize")}
        disabled
        onChange={() => {}}
      />
    </div>
  );
}
