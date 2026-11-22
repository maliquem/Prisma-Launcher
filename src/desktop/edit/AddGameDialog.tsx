import { useEffect, useState } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useAddManualGame, useRomFolders, useSaveRomFolder, useScanRoms } from "../../data/queries";
import type { RomPreview, ScanMode } from "../../data/types";
import Button from "../../ui/Button";
import Segmented from "../../ui/Segmented";
import ViewSwap from "../../ui/ViewSwap";
import { ProfileSelect } from "../emulators/parts";
import { PlatformSelect, SCAN_MODES } from "../settings/emulators/EmulatorsPage";
import DialogFrame from "./DialogFrame";

/** Aba ROMs: uma pasta de ROMs com plataforma, emulador e quando varrer; a prévia mostra o que entra. */
function RomsPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const folders = useRomFolders().data ?? [];
  const saveFolder = useSaveRomFolder();
  const scan = useScanRoms();
  const [path, setPath] = useState("");
  const [platform, setPlatform] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<number | null>(null);
  const [mode, setMode] = useState<ScanMode>("daily");
  const [preview, setPreview] = useState<RomPreview[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!path) return;
    let live = true;
    setPreview(null);
    setError(null);
    // Espera a digitação parar: cada prévia varre a pasta inteira no núcleo.
    const id = setTimeout(() => {
      api
        .previewRoms({ id: null, path, platform, profileId: null, scan: "manual", lastScan: null })
        .then((r) => live && setPreview(r), (e) => live && setError(errorText(e)));
    }, 400);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [path, platform]);

  async function choose() {
    setError(null);
    try {
      const f = await api.pickFolder();
      if (f !== null) setPath(f);
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function addFolder() {
    setError(null);
    setBusy(true);
    try {
      // A mesma pasta já cadastrada é atualizada, não duplicada.
      const existing = folders.find((f) => f.path.toLowerCase() === path.toLowerCase());
      const id = await saveFolder.mutateAsync({ id: existing?.id ?? null, path, platform, profileId, scan: mode, lastScan: existing?.lastScan ?? null });
      await scan.mutateAsync([id]);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="edit-form">
      <div className="edit-field">
        <label className="mono" htmlFor="add-roms-path">
          {t("add.roms.folder")}
        </label>
        <div className="add-buttons">
          <input id="add-roms-path" type="text" placeholder="D:\ROMs\SNES" value={path} onChange={(e) => setPath(e.target.value)} />
          <Button variant="outline" className="edit-btn" onClick={() => void choose()}>
            {t("add.roms.choose")}
          </Button>
        </div>
      </div>
      <div className="add-roms-grid">
        <div className="edit-field">
          <span className="mono">{t("emu.platform")}</span>
          <PlatformSelect label={t("emu.platform")} value={platform} onChange={setPlatform} />
        </div>
        <div className="edit-field">
          <span className="mono">{t("emu.emulator")}</span>
          <ProfileSelect label={t("emu.emulator")} value={profileId} onChange={setProfileId} platform={platform} />
        </div>
      </div>
      <div className="edit-field">
        <span className="mono">{t("add.roms.when")}</span>
        <Segmented<ScanMode> label={t("add.roms.when")} value={mode} onChange={setMode} options={SCAN_MODES.map((m) => ({ value: m, label: t(`emu.scan.${m}`) }))} />
        <p className="dialog-note">{t("add.roms.whenHint")}</p>
      </div>
      {path && preview === null && !error && (
        <p className="dialog-note" role="status">
          {t("add.roms.looking")}
        </p>
      )}
      {preview !== null && preview.length === 0 && (
        <p className="dialog-note" role="status">
          {t("add.roms.none")}
        </p>
      )}
      {preview !== null && preview.length > 0 && (
        <>
          <p className="dialog-note mono">{t("add.roms.found", { count: preview.length })}</p>
          <ul className="add-found" aria-label={t("add.roms.foundLabel")}>
            {preview.slice(0, 300).map((r) => (
              <li key={r.file} className="add-rom">
                <span>{r.name}</span>
                <span className="add-path" title={r.file}>
                  {r.file}
                </span>
                <span className="emu-chip">{r.platform}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {!path && <p className="dialog-note">{t("add.roms.needFolder")}</p>}
      {error && (
        <p className="dialog-error" role="alert">
          {error}
        </p>
      )}
      <div className="edit-actions">
        <Button className="edit-btn edit-primary" disabled={busy || !path || !preview?.length} onClick={() => void addFolder()}>
          {busy ? t("add.roms.adding") : preview?.length ? t("add.roms.add", { count: preview.length }) : t("add.roms.addNone")}
        </Button>
      </div>
    </div>
  );
}

/**
 * Adicionar jogo manual: um .exe (com nome opcional) ou a varredura de uma pasta. Depois do
 * .exe, quem chama abre a escolha de metadados (`onAdded`).
 */
export default function AddGameDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  /** Recebe o id do jogo adicionado por um .exe. */
  onAdded?: (id: number) => void;
}) {
  const t = useT();
  const add = useAddManualGame();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<string[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<"program" | "roms">("program");

  async function pickOne() {
    setError(null);
    setBusy(true);
    try {
      const exe = await api.pickExe();
      if (exe === null) return;
      const id = await add.mutateAsync({ exe, name: name.trim() || null });
      onAdded?.(id);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function scan() {
    setError(null);
    setBusy(true);
    try {
      const folder = await api.pickFolder();
      if (folder === null) return;
      const exes = await api.scanFolder(folder);
      setFound(exes);
      setChecked(new Set());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function addChecked() {
    if (!found) return;
    setError(null);
    setBusy(true);
    const failed: string[] = [];
    let lastError: unknown = null;
    for (const exe of found.filter((p) => checked.has(p))) {
      try {
        await add.mutateAsync({ exe, name: null });
      } catch (e) {
        failed.push(exe);
        lastError = e;
      }
    }
    setBusy(false);
    if (failed.length === 0) {
      onClose();
      return;
    }
    // Os que falharam ficam marcados, para tentar de novo.
    setFound(failed);
    setChecked(new Set(failed));
    setError(errorText(lastError));
  }

  function toggle(p: string) {
    setChecked((s) => {
      const n = new Set(s);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });
  }

  return (
    <DialogFrame title={t("add.title")} onClose={onClose} wide testId="add-dialog">
      <div className="edit-form">
      <Segmented<"program" | "roms">
        label={t("add.kind")}
        value={tab}
        onChange={setTab}
        options={[
          { value: "program", label: t("add.tab.program") },
          { value: "roms", label: t("add.tab.roms") },
        ]}
      />
      <ViewSwap view={tab}>
      {tab === "roms" ? (
        <RomsPanel onClose={onClose} />
      ) : (
      <div className="edit-form">
      <div className="edit-field">
        <label className="mono" htmlFor="add-name">
          {t("add.name")}
        </label>
        <input id="add-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="add-buttons">
        <Button
          variant={found?.length ? "outline" : "solid"}
          className={found?.length ? "edit-btn" : "edit-btn edit-primary"}
          disabled={busy}
          onClick={() => void pickOne()}
        >
          {t("add.pickExe")}
        </Button>
        <Button variant="outline" className="edit-btn" disabled={busy} onClick={() => void scan()}>
          {t("add.scan")}
        </Button>
      </div>
      {found !== null && found.length === 0 && (
        <p className="dialog-note" role="status">
          {t("add.scanEmpty")}
        </p>
      )}
      {found !== null && found.length > 0 && (
        <>
          <p className="dialog-note mono">{t("add.scanResults", { count: found.length })}</p>
          <ul className="add-found" aria-label={t("add.scanResultsLabel")}>
            {found.map((p) => (
              <li key={p}>
                <label className="edit-check">
                  <input type="checkbox" checked={checked.has(p)} onChange={() => toggle(p)} />
                  <span className="add-path" title={p}>
                    {p}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="edit-actions">
            <Button
              className="edit-btn edit-primary"
              disabled={busy || checked.size === 0}
              onClick={() => void addChecked()}
            >
              {t("add.addSelected", { count: checked.size })}
            </Button>
          </div>
          {checked.size === 0 && <p className="dialog-note">{t("add.needChecked")}</p>}
        </>
      )}
      {error && (
        <p className="dialog-error" role="alert" data-testid="add-error">
          {error}
        </p>
      )}
      </div>
      )}
      </ViewSwap>
      </div>
    </DialogFrame>
  );
}
