import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import { formatBytes } from "../edit/game/tabs/Install";
import { useConfirm } from "../edit/ConfirmDialog";
import Choice, { ChoiceCards, ChoiceRows } from "./Choice";
import { Check, Row } from "./layout";

const MODES = ["install", "portable"] as const;
const MEDIA = ["appdata", "launcher", "custom"] as const;
type MediaKind = (typeof MEDIA)[number];

const samePath = (a: string, b: string) =>
  a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();
/** Mesma unidade (`C:`): mover é renomear e não precisa de espaço livre. */
const sameDrive = (a: string, b: string) =>
  a[1] === ":" && a.slice(0, 2).toLowerCase() === b.slice(0, 2).toLowerCase();

/**
 * Modo instalado ou portátil e a pasta das mídias. As duas mudanças movem arquivos com o banco fechado:
 * o launcher grava o pedido, fecha e abre de novo. A boas-vindas mostra cada parte num passo (`only`),
 * com o modo em cartões.
 */
export default function Storage({ only }: { only?: "install" | "media" }) {
  const t = useT();
  const info = useQuery({ queryKey: keys.installMode, queryFn: api.installMode });
  if (info.isError)
    return (
      <p className="err-text" role="alert">
        {errorText(info.error, t)}
      </p>
    );
  if (!info.data) return null;
  return (
    <>
      {info.data.errors.length > 0 && (
        <div className="err-text" role="alert">
          <p>{t("settings.storageErrors")}</p>
          {info.data.errors.map((e) => (
            <p key={`${e.kind}:${e.path}`} className="set-path">
              {t(`settings.storageError.${e.kind}`, { path: e.path })} ({e.detail})
            </p>
          ))}
        </div>
      )}
      {only !== "media" && <InstallMode info={info.data} cards={only === "install"} />}
      {only !== "install" && <MediaFolder info={info.data} rows={only === "media"} />}
    </>
  );
}

function InstallMode({ info, cards }: { info: api.InstallInfo; cards: boolean }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const [confirm, dialog] = useConfirm();
  const [want, setWant] = useState<api.InstallMode>(info.mode);
  const [shortcuts, setShortcuts] = useState<api.Shortcuts>({ startMenu: true, desktop: false });
  const [busy, setBusy] = useState(false);
  // Modo instalado com o exe solto (baixado, sem instalador) também oferece instalar.
  const pending = want !== info.mode || (want === "install" && !info.installed);

  const apply = async () => {
    if (busy) return;
    const ok = await confirm({
      title: t("settings.installConfirmTitle"),
      message: t(`settings.installConfirm.${want}`),
      confirmLabel: t("settings.installApply"),
    });
    if (!ok) return;
    setBusy(true);
    try {
      // Quando muda algo o launcher fecha aqui; voltar é só atalho novo numa instalação que já existia.
      await api.setInstallMode(want, want === "install" ? shortcuts : undefined);
      toast.show(t("settings.installDone"));
      void qc.invalidateQueries({ queryKey: keys.installMode });
    } catch (e) {
      toast.show(errorText(e, t), { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {cards ? (
        <ChoiceCards
          label={t("settings.installMode")}
          value={want}
          options={MODES.map((v) => ({
            value: v,
            label: t(`welcome.install.${v}`),
            text: t(`welcome.install.${v}Text`),
            badge: v === "install" ? t("welcome.recommended") : undefined,
          }))}
          onChange={setWant}
        />
      ) : (
        <Choice
          label={t("settings.installMode")}
          value={want}
          options={MODES.map((v) => ({ value: v, label: t(`settings.installMode.${v}`) }))}
          onChange={setWant}
          hint={t("settings.installModeHint")}
        />
      )}
      {pending && want === "install" && (
        <>
          <Check
            sub
            label={t("settings.installShortcutStart")}
            checked={shortcuts.startMenu}
            onChange={(v) => setShortcuts({ ...shortcuts, startMenu: v })}
          />
          <Check
            sub
            label={t("settings.installShortcutDesktop")}
            checked={shortcuts.desktop}
            onChange={(v) => setShortcuts({ ...shortcuts, desktop: v })}
          />
        </>
      )}
      {pending && (
        <Row name={t("settings.installApply")} hint={t("settings.installApplyHint")} data-sub>
          <div className="set-row">
            <Button variant="outline" className="edit-btn" aria-disabled={busy} onClick={() => void apply()}>
              {t("settings.installApply")}
            </Button>
            {want !== info.mode && (
              <Button variant="ghost" className="edit-btn" onClick={() => setWant(info.mode)}>
                {t("common.cancel")}
              </Button>
            )}
          </div>
        </Row>
      )}
      <Row stack name={t("settings.dataDir")}>
        <p className="set-value set-path">{info.dataDir}</p>
      </Row>
      {dialog}
    </>
  );
}

function MediaFolder({ info, rows }: { info: api.InstallInfo; rows: boolean }) {
  const t = useT();
  const toast = useToast();
  const [confirm, dialog] = useConfirm();
  const launcher = info.mediaLauncher;
  const current: MediaKind = samePath(info.mediaDir, info.mediaAppdata)
    ? "appdata"
    : launcher && samePath(info.mediaDir, launcher)
      ? "launcher"
      : "custom";
  // Pasta escolhida e ainda não aplicada; `null` = a atual.
  const [target, setTarget] = useState<{ kind: MediaKind; dir: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const dir = target?.dir ?? info.mediaDir;
  const space = useQuery({ queryKey: keys.mediaSpace(dir), queryFn: () => api.mediaSpace(dir) }).data;
  const noRoom =
    target !== null && !sameDrive(target.dir, info.mediaDir) && space?.free != null && space.free < space.used.bytes;

  const choose = async (kind: MediaKind) => {
    if (kind !== "custom") {
      const next = kind === "appdata" ? info.mediaAppdata : (launcher ?? info.mediaAppdata);
      return setTarget(kind === current ? null : { kind, dir: next });
    }
    const picked = await api.pickFolder();
    if (picked && !samePath(picked, info.mediaDir)) setTarget({ kind, dir: picked });
  };

  const move = async () => {
    if (!target || busy || noRoom) return;
    const ok = await confirm({
      title: t("settings.mediaConfirmTitle"),
      message: t("settings.mediaConfirmBody", { dir: target.dir }),
      confirmLabel: t("settings.mediaMove"),
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.setMediaDir(target.dir); // o launcher fecha e abre já com a pasta nova
    } catch (e) {
      toast.show(errorText(e, t), { tone: "error" });
      setBusy(false);
    }
  };

  const used = space?.used;
  return (
    <>
      {rows ? (
        <ChoiceRows
          label={t("settings.mediaDir")}
          value={target?.kind ?? current}
          options={MEDIA.filter((v) => v !== "launcher" || launcher).map((v) => ({
            value: v,
            label: t(`welcome.folders.${v}`),
            detail:
              v === "appdata"
                ? info.mediaAppdata
                : v === "launcher"
                  ? (launcher ?? "")
                  : target?.kind === "custom"
                    ? target.dir
                    : current === "custom"
                      ? info.mediaDir
                      : t("welcome.folders.customHint"),
            badge: v === (info.mode === "portable" ? "launcher" : "appdata") ? t("welcome.folders.default") : undefined,
          }))}
          onChange={(v) => void choose(v)}
        />
      ) : (
        <Choice
          label={t("settings.mediaDir")}
          value={target?.kind ?? current}
          options={MEDIA.filter((v) => v !== "launcher" || launcher).map((v) => ({
            value: v,
            label: t(`settings.mediaDir.${v}`),
          }))}
          onChange={(v) => void choose(v)}
          hint={t("settings.mediaDirHint")}
        />
      )}
      <Row stack name={t(target ? "settings.mediaTarget" : "settings.mediaCurrent")} data-sub>
        <p className="set-value set-path" data-testid="media-dir">
          {dir}
        </p>
        {used && (
          <p className="set-hint">
            {used.games > 0
              ? t("settings.mediaUsage", {
                  count: used.games,
                  size: formatBytes(used.bytes),
                  each: formatBytes(used.bytes / used.games),
                })
              : t("settings.mediaUsageNone")}
            {space.free != null && ` ${t("settings.mediaFree", { size: formatBytes(space.free) })}`}
          </p>
        )}
        {noRoom && (
          <p className="err-text" role="alert">
            {t("settings.mediaNoRoom")}
          </p>
        )}
        {target && (
          <div className="set-row">
            <Button
              variant="outline"
              className="edit-btn"
              aria-disabled={busy || noRoom}
              onClick={() => void move()}
            >
              {t("settings.mediaMove")}
            </Button>
            {target.kind === "custom" && (
              <Button variant="ghost" className="edit-btn" onClick={() => void choose("custom")}>
                {t("settings.mediaPick")}
              </Button>
            )}
            <Button variant="ghost" className="edit-btn" onClick={() => setTarget(null)}>
              {t("common.cancel")}
            </Button>
          </div>
        )}
      </Row>
      {dialog}
    </>
  );
}
