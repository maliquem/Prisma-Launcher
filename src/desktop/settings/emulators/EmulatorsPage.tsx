import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import * as api from "../../../data/api";
import { errorText } from "../../../data/errors";
import { useT } from "../../../data/i18n";
import {
  useDeleteEmulator,
  useDeleteRomFolder,
  useEmulatorDefaults,
  useEmulatorPlatforms,
  useEmulators,
  useGames,
  useRomFolders,
  useSaveEmulator,
  useSaveRomFolder,
  useScanRoms,
  useSetEmulatorDefault,
} from "../../../data/queries";
import type {
  Emulator,
  EmulatorProfile,
  RomFolder,
  ScanMode,
} from "../../../data/types";
import Button from "../../../ui/Button";
import { DUR, EASE_SMOOTH, STAGGER_MAX } from "../../../ui/motion";
import Segmented from "../../../ui/Segmented";
import ViewSwap from "../../../ui/ViewSwap";
import { useToast } from "../../../ui/Toast";
import { EmuLogo, ProfileSelect, profileLabel } from "../../emulators/parts";
import "./emulators.css";
import { CloseIcon, ChevronRightIcon, ReloadIcon } from "../../../ui/icons";
import { useConfirm } from "../../edit/ConfirmDialog";
import LoadError from "../../../ui/LoadError";
import EmuSaves, { useEmuSavesLine } from "../../saves/EmuSaves";

type Tab = "emus" | "plats" | "folders";
export const SCAN_MODES: ScanMode[] = ["startup", "daily", "manual"];
const VARS = ["{rom}", "{romDir}", "{romName}", "{romNameNoExt}", "{emuDir}"];
const SAMPLE_ROM = "D:\\ROMs\\SNES\\Chrono Trigger (USA).sfc";

const item = (i: number) => ({
  initial: { opacity: 0, y: 6 },
  animate: {
    opacity: 1,
    y: 0,
    transition: {
      duration: DUR.fast,
      ease: EASE_SMOOTH,
      delay: Math.min(i, STAGGER_MAX) * DUR.stagger,
    },
  },
  exit: { opacity: 0, transition: { duration: DUR.quick } },
});

const list = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim().replace(/^\./, ""))
    .filter(Boolean);

/** A linha que o launcher monta, com uma ROM de exemplo (só para mostrar; o núcleo é quem expande). */
export function previewLine(exe: string, args: string): string {
  const dir = exe.replace(/[\\/][^\\/]*$/, "");
  const file = SAMPLE_ROM.split("\\").pop() ?? "";
  const vars: Record<string, string> = {
    "{rom}": SAMPLE_ROM,
    "{ImagePath}": SAMPLE_ROM,
    "{romDir}": "D:\\ROMs\\SNES",
    "{ImageDir}": "D:\\ROMs\\SNES",
    "{romName}": file,
    "{ImageName}": file,
    "{romNameNoExt}": file.replace(/\.[^.]*$/, ""),
    "{ImageNameNoExt}": file.replace(/\.[^.]*$/, ""),
    "{emuDir}": dir,
    "{EmulatorDir}": dir,
  };
  return `${exe || "…"} ${args.replace(/\{\w+\}/g, (v) => vars[v] ?? v)}`;
}

function useFail() {
  const toast = useToast();
  return (e: unknown) => toast.show(errorText(e), { tone: "error" });
}

/* ---------- Emuladores ---------- */

function ProfileCard({
  emu,
  p,
  i,
  open,
  onOpen,
  onChange,
  onDuplicate,
  onRemove,
}: {
  emu: Emulator;
  p: EmulatorProfile;
  i: number;
  open: boolean;
  onOpen(): void;
  onChange(p: Partial<EmulatorProfile>): void;
  onDuplicate(): void;
  onRemove(): void;
}) {
  const t = useT();
  const isCore = emu.preset === "retroarch" && p.presetKey !== null;
  return (
    <motion.div
      className="emu-prof"
      data-open={open || undefined}
      data-off={!p.enabled || undefined}
      {...item(i)}
    >
      <div className="emu-prof-head">
        <button
          type="button"
          className="emu-prof-toggle"
          aria-expanded={open}
          onClick={onOpen}
        >
          <span className="emu-chev" aria-hidden="true">
            <ChevronRightIcon />
          </span>
          <span className="emu-prof-title">
            <b>{p.name || t("emu.profileUnnamed")}</b>
            <span className="emu-prof-sub">
              {p.platforms.map((x) => (
                <span key={x} className="emu-chip">
                  {x}
                </span>
              ))}
              <span className="mono emu-ext">
                {p.extensions.map((x) => `.${x}`).join(" ")}
              </span>
            </span>
          </span>
        </button>
        <label className="edit-check">
          <input
            type="checkbox"
            checked={p.enabled}
            onChange={(e) => onChange({ enabled: e.target.checked })}
            aria-label={t("emu.useProfile", { name: p.name })}
          />
          <span>{t("emu.enabled")}</span>
        </label>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="emu-prof-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{
              height: "auto",
              opacity: 1,
              transition: { duration: DUR.medium, ease: EASE_SMOOTH },
            }}
            exit={{
              height: 0,
              opacity: 0,
              transition: { duration: DUR.fast, ease: EASE_SMOOTH },
            }}
          >
            <div className="emu-grid">
              <label className="emu-fld">
                <span className="set-label mono">{t("emu.name")}</span>
                <input
                  className="field"
                  value={p.name}
                  onChange={(e) => onChange({ name: e.target.value })}
                />
              </label>
              <label className="emu-fld">
                <span className="set-label mono">{t("emu.platforms")}</span>
                <input
                  key={p.platforms.join()}
                  className="field"
                  defaultValue={p.platforms.join(", ")}
                  onBlur={(e) => onChange({ platforms: list(e.target.value) })}
                />
              </label>
              <label className="emu-fld emu-full">
                <span className="set-label mono">{t("emu.args")}</span>
                <input
                  className="field mono"
                  value={p.args}
                  onChange={(e) => onChange({ args: e.target.value })}
                />
              </label>
              <div className="emu-vars emu-full">
                <span className="set-label mono">{t("emu.insert")}</span>
                {VARS.map((v) => (
                  <Button
                    key={v}
                    variant="outline"
                    className="edit-btn mono"
                    onClick={() => onChange({ args: `${p.args} ${v}`.trim() })}
                  >
                    {v}
                  </Button>
                ))}
              </div>
              <label className="emu-fld">
                <span className="set-label mono">{t("emu.extensions")}</span>
                <input
                  key={p.extensions.join()}
                  className="field mono"
                  defaultValue={p.extensions.join(", ")}
                  onBlur={(e) => onChange({ extensions: list(e.target.value) })}
                />
              </label>
              <label className="emu-fld">
                <span className="set-label mono">{t("emu.workdir")}</span>
                <input
                  className="field mono"
                  placeholder="{emuDir}"
                  value={p.workdir}
                  onChange={(e) => onChange({ workdir: e.target.value })}
                />
              </label>
              <div className="emu-fld emu-full">
                <span className="set-label mono">{t("emu.preview")}</span>
                <p className="emu-preview mono">
                  {previewLine(emu.exe, p.args)}
                </p>
              </div>
              <div className="set-row emu-full emu-end">
                <Button
                  variant="outline"
                  className="edit-btn"
                  onClick={onDuplicate}
                >
                  {t("emu.duplicate")}
                </Button>
                {!isCore && (
                  <Button
                    variant="outline"
                    className="edit-btn"
                    onClick={onRemove}
                  >
                    {t("emu.removeProfile")}
                  </Button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function EmulatorEditor({
  emu,
  onDeleted,
  dirtyRef,
}: {
  emu: Emulator;
  onDeleted(): void;
  dirtyRef: MutableRefObject<boolean>;
}) {
  const t = useT();
  const fail = useFail();
  const save = useSaveEmulator();
  const del = useDeleteEmulator();
  const [confirm, confirmDialog] = useConfirm();
  const [draft, setDraft] = useState(emu);
  const [open, setOpen] = useState<number | null>(null);
  // Só o conteúdo salvo conta: recarregar a lista (trocar de aba, voltar à janela) não apaga a edição.
  const saved = JSON.stringify(emu);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setDraft(emu), [saved]);
  const dirty = JSON.stringify(draft) !== saved;
  useEffect(() => {
    dirtyRef.current = dirty;
    return () => void (dirtyRef.current = false);
  }, [dirty, dirtyRef]);
  const isRa = draft.preset === "retroarch";

  const setProfile = (i: number, p: Partial<EmulatorProfile>) =>
    setDraft((d) => ({
      ...d,
      profiles: d.profiles.map((x, j) => (j === i ? { ...x, ...p } : x)),
    }));
  const addProfile = (p: EmulatorProfile) => {
    setDraft((d) => ({ ...d, profiles: [...d.profiles, p] }));
    setOpen(draft.profiles.length);
  };

  async function changeExe() {
    try {
      const exe = await api.pickExe();
      if (exe) setDraft((d) => ({ ...d, exe }));
    } catch (e) {
      fail(e);
    }
  }

  return (
    <section className="emu-main" aria-label={draft.name}>
      <div className="emu-head">
        <EmuLogo emu={draft} size={44} />
        <div className="emu-head-text">
          <input
            className="field emu-name"
            aria-label={t("emu.name")}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
          <p className="emu-path mono" title={draft.exe}>
            <span
              className="emu-dot"
              data-bad={!draft.exe || undefined}
              aria-hidden="true"
            />
            {draft.exe || t("emu.noExe")}
          </p>
        </div>
        <Button
          variant="outline"
          className="edit-btn"
          onClick={() => void changeExe()}
        >
          {t("emu.changeExe")}
        </Button>
        <Button
          variant="outline"
          className="edit-btn"
          onClick={async () => {
            if (emu.id === null) return;
            const ok = await confirm({
              title: t("emu.removeTitle", { name: emu.name }),
              message: t("emu.removeBody"),
              confirmLabel: t("emu.remove"),
            });
            if (ok) del.mutate(emu.id, { onSuccess: onDeleted, onError: fail });
          }}
        >
          {t("emu.remove")}
        </Button>
        {confirmDialog}
      </div>

      <div className="emu-secth">
        <span className="set-label mono">
          {t(isRa ? "emu.cores" : "emu.profiles")}
        </span>
        <Button
          variant="outline"
          className="edit-btn"
          onClick={() =>
            addProfile({
              id: null,
              name: draft.name,
              platforms: [],
              args: '"{rom}"',
              extensions: [],
              workdir: "",
              enabled: true,
              presetKey: null,
            })
          }
        >
          {t("emu.addProfile")}
        </Button>
      </div>
      <div className="emu-profs">
        <AnimatePresence initial={false}>
          {draft.profiles.map((p, i) => (
            <ProfileCard
              key={p.id ?? `new-${i}`}
              emu={draft}
              p={p}
              i={i}
              open={open === i}
              onOpen={() => setOpen(open === i ? null : i)}
              onChange={(x) => setProfile(i, x)}
              onDuplicate={() =>
                addProfile({
                  ...p,
                  id: null,
                  presetKey: null,
                  name: `${p.name} (2)`,
                })
              }
              onRemove={() =>
                setDraft((d) => ({
                  ...d,
                  profiles: d.profiles.filter((_, j) => j !== i),
                }))
              }
            />
          ))}
        </AnimatePresence>
      </div>
      {isRa && <p className="set-hint">{t("emu.coresHint")}</p>}

      <EmuSaves emu={draft} />

      <div className="set-row emu-save">
        <Button
          className="edit-btn edit-primary"
          disabled={!dirty || save.isPending || !draft.name.trim()}
          onClick={() => save.mutate(draft, { onError: fail })}
        >
          {t("emu.save")}
        </Button>
        {dirty && (
          <Button
            variant="outline"
            className="edit-btn"
            onClick={() => setDraft(emu)}
          >
            {t("emu.discard")}
          </Button>
        )}
      </div>
    </section>
  );
}

function EmulatorsTab({ canLeave, dirtyRef }: { canLeave(): Promise<boolean>; dirtyRef: MutableRefObject<boolean> }) {
  const t = useT();
  const fail = useFail();
  const emuQ = useEmulators();
  const emus = emuQ.data ?? [];
  const save = useSaveEmulator();
  const [sel, setSel] = useState<number | null>(null);
  const [found, setFound] = useState<Emulator[] | null>(null);
  const [busy, setBusy] = useState(false);
  const current = emus.find((e) => e.id === sel) ?? emus[0] ?? null;

  async function add() {
    if (!(await canLeave())) return;
    try {
      const exe = await api.pickExe();
      if (!exe) return;
      const id = await save.mutateAsync(await api.emulatorFromExe(exe));
      setSel(id);
    } catch (e) {
      fail(e);
    }
  }

  async function search() {
    if (busy) return;
    setBusy(true);
    try {
      setFound(await api.findEmulators());
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function addFound(e: Emulator) {
    if (!(await canLeave())) return;
    try {
      const id = await save.mutateAsync(e);
      setFound((f) => f?.filter((x) => x.exe !== e.exe) ?? null);
      setSel(id);
    } catch (err) {
      fail(err);
    }
  }

  const enabled = (e: Emulator) => e.profiles.filter((p) => p.enabled).length;

  return (
    <div className="emu-layout">
      <aside className="emu-side">
        <div className="set-row">
          <Button variant="outline" className="edit-btn" onClick={() => void add()}>
            {t("emu.add")}
          </Button>
          <Button
            variant="outline"
            className="edit-btn"
            aria-disabled={busy}
            onClick={() => void search()}
          >
            {busy ? t("emu.searching") : t("emu.search")}
          </Button>
        </div>
        <p className="set-hint">{t("emu.addHint")}</p>
        {found !== null && (
          <div className="emu-found" role="status">
            {found.length === 0 ? (
              <p className="set-hint">{t("emu.foundNone")}</p>
            ) : (
              <ul className="emu-list">
                {found.map((e, i) => (
                  <motion.li key={e.exe} {...item(i)}>
                    <div className="emu-row">
                      <EmuLogo emu={e} />
                      <span className="emu-row-text">
                        <b>{e.name}</b>
                        <small className="mono" title={e.exe}>
                          {e.exe}
                        </small>
                      </span>
                      <Button
                        variant="outline"
                        className="edit-btn"
                        onClick={() => void addFound(e)}
                      >
                        {t("emu.addFound")}
                      </Button>
                    </div>
                  </motion.li>
                ))}
              </ul>
            )}
          </div>
        )}
        <ul className="emu-list" aria-label={t("emu.list")}>
          {emus.map((e, i) => (
            <motion.li key={e.id} {...item(i)}>
              <button
                type="button"
                className="emu-row"
                aria-pressed={e.id === current?.id}
                onClick={() => void (e.id === current?.id ? null : canLeave().then((ok) => ok && setSel(e.id)))}
              >
                <EmuLogo emu={e} />
                <span className="emu-row-text">
                  <b>{e.name}</b>
                  <small>
                    <span
                      className="emu-dot"
                      data-bad={!e.exe || undefined}
                      aria-hidden="true"
                    />
                    {e.exe
                      ? t("emu.profileCount", { count: enabled(e) })
                      : t("emu.noExe")}
                    <EmuSavesLine emu={e} />
                  </small>
                </span>
              </button>
            </motion.li>
          ))}
        </ul>
        {emuQ.isError ? (
          <LoadError error={emuQ.error} onRetry={() => void emuQ.refetch()} />
        ) : (
          emuQ.isSuccess && emus.length === 0 && <p className="set-hint">{t("emu.empty")}</p>
        )}
      </aside>
      {current && (
        <EmulatorEditor
          key={current.id}
          emu={current}
          onDeleted={() => setSel(null)}
          dirtyRef={dirtyRef}
        />
      )}
    </div>
  );
}

/* ---------- Plataformas ---------- */

export function PlatformsTab() {
  const t = useT();
  const fail = useFail();
  const emuQ = useEmulators();
  const emus = emuQ.data ?? [];
  const defaults = useEmulatorDefaults().data ?? {};
  const games = useGames().data ?? [];
  const set = useSetEmulatorDefault();

  const rows = useMemo(() => {
    const count = new Map<string, number>();
    for (const g of games)
      if (g.launch.kind === "emulator")
        count.set(g.launch.platform, (count.get(g.launch.platform) ?? 0) + 1);
    const plats = new Set<string>(count.keys());
    for (const e of emus)
      for (const p of e.profiles)
        if (p.enabled) p.platforms.forEach((x) => plats.add(x));
    return [...plats]
      .sort((a, b) => a.localeCompare(b))
      .map((p) => ({ p, n: count.get(p) ?? 0 }));
  }, [games, emus]);

  const serving = (plat: string) =>
    emus.flatMap((e) =>
      e.profiles
        .filter(
          (p) =>
            p.enabled &&
            p.id !== null &&
            p.platforms.some((x) => x.toLowerCase() === plat.toLowerCase()),
        )
        .map((p) => ({ e, p })),
    );

  return (
    <div className="emu-tab">
      <p className="set-hint">{t("emu.platsHint")}</p>
      <table className="emu-tbl">
        <thead>
          <tr>
            <th>{t("emu.platform")}</th>
            <th>{t("emu.games")}</th>
            <th>{t("emu.default")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ p, n }, i) => {
            const opts = serving(p);
            return (
              <motion.tr key={p} {...item(i)}>
                <td>
                  <b>{p}</b>
                </td>
                <td className="mono">{n}</td>
                <td>
                  {opts.length === 0 ? (
                    <span className="emu-badge">
                      {t("emu.noneForPlatform")}
                    </span>
                  ) : (
                    <select
                      className="field"
                      aria-label={t("emu.defaultFor", { platform: p })}
                      value={defaults[p] ?? ""}
                      onChange={(ev) =>
                        set.mutate(
                          {
                            platform: p,
                            profile: ev.target.value
                              ? Number(ev.target.value)
                              : null,
                          },
                          { onError: fail },
                        )
                      }
                    >
                      <option value="">{t("emu.auto")}</option>
                      {opts.map(({ e, p: prof }) => (
                        <option key={prof.id} value={prof.id ?? ""}>
                          {profileLabel(e, prof)}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
              </motion.tr>
            );
          })}
        </tbody>
      </table>
      {emuQ.isError ? (
        <LoadError error={emuQ.error} onRetry={() => void emuQ.refetch()} />
      ) : (
        emuQ.isSuccess && rows.length === 0 && <p className="set-hint">{t("emu.platsEmpty")}</p>
      )}
    </div>
  );
}

/* ---------- Pastas de ROMs ---------- */

/** Plataforma da pasta: uma fixa ou "pelo nome de cada subpasta" (valor vazio). */
export function PlatformSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange(v: string | null): void;
}) {
  const t = useT();
  const plats = useEmulatorPlatforms().data ?? [];
  const all = value && !plats.includes(value) ? [value, ...plats] : plats;
  return (
    <select
      className="field"
      aria-label={label}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
    >
      <option value="">{t("emu.bySubfolder")}</option>
      {all.map((p) => (
        <option key={p} value={p}>
          {p}
        </option>
      ))}
    </select>
  );
}

function when(ts: number | null, never: string): string {
  return ts
    ? new Date(ts * 1000).toLocaleString(undefined, {
        dateStyle: "short",
        timeStyle: "short",
      })
    : never;
}

function FoldersTab() {
  const t = useT();
  const fail = useFail();
  const foldersQ = useRomFolders();
  const folders = foldersQ.data ?? [];
  const save = useSaveRomFolder();
  const del = useDeleteRomFolder();
  const scan = useScanRoms();
  const [confirm, confirmDialog] = useConfirm();

  const edit = (f: RomFolder, p: Partial<RomFolder>) =>
    save.mutate({ ...f, ...p }, { onError: fail });

  async function add() {
    try {
      const path = await api.pickFolder();
      if (!path) return;
      const id = await save.mutateAsync({
        id: null,
        path,
        platform: null,
        profileId: null,
        scan: "daily",
        lastScan: null,
      });
      scan.mutate([id], { onError: fail });
    } catch (e) {
      fail(e);
    }
  }

  return (
    <div className="emu-tab">
      <div className="set-row">
        <Button variant="outline" className="edit-btn" onClick={() => void add()}>
          {t("emu.addFolder")}
        </Button>
        <Button
          variant="outline"
          className="edit-btn"
          aria-disabled={scan.isPending || folders.length === 0}
          onClick={() =>
            !scan.isPending &&
            scan.mutate(
              folders.flatMap((f) => (f.id === null ? [] : [f.id])),
              { onError: fail },
            )
          }
        >
          {scan.isPending ? t("emu.scanning") : t("emu.scanAll")}
        </Button>
      </div>
      <table className="emu-tbl">
        <thead>
          <tr>
            <th>{t("emu.folder")}</th>
            <th>{t("emu.platform")}</th>
            <th>{t("emu.emulator")}</th>
            <th>{t("emu.scan")}</th>
            <th>{t("emu.lastScan")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <AnimatePresence initial={false}>
            {folders.map((f, i) => (
              <motion.tr key={f.id} {...item(i)}>
                <td className="mono emu-path-cell" title={f.path}>
                  {f.path}
                </td>
                <td>
                  <PlatformSelect
                    label={t("emu.platformOf", { path: f.path })}
                    value={f.platform}
                    onChange={(v) => edit(f, { platform: v })}
                  />
                </td>
                <td>
                  <ProfileSelect
                    className="field"
                    platform={f.platform}
                    label={t("emu.emulatorOf", { path: f.path })}
                    value={f.profileId}
                    onChange={(v) => edit(f, { profileId: v })}
                  />
                </td>
                <td>
                  <select
                    className="field"
                    aria-label={t("emu.scanOf", { path: f.path })}
                    value={f.scan}
                    onChange={(e) =>
                      edit(f, { scan: e.target.value as ScanMode })
                    }
                  >
                    {SCAN_MODES.map((m) => (
                      <option key={m} value={m}>
                        {t(`emu.scan.${m}`)}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="mono">{when(f.lastScan, t("emu.never"))}</td>
                <td className="emu-row-actions">
                  <Button
                    variant="outline"
                    className="edit-btn"
                    aria-label={t("emu.scanNowOf", { path: f.path })}
                    onClick={() =>
                      f.id !== null && scan.mutate([f.id], { onError: fail })
                    }
                  >
                    <ReloadIcon />
                  </Button>
                  <Button
                    variant="outline"
                    className="edit-btn"
                    aria-label={t("emu.removeFolder", { path: f.path })}
                    onClick={async () => {
                      if (f.id === null) return;
                      const ok = await confirm({
                        title: t("emu.removeFolderTitle"),
                        message: t("emu.removeFolderBody", { path: f.path }),
                        confirmLabel: t("common.remove"),
                      });
                      if (ok) del.mutate(f.id, { onError: fail });
                    }}
                  >
                    <CloseIcon />
                  </Button>
                </td>
              </motion.tr>
            ))}
          </AnimatePresence>
        </tbody>
      </table>
      {foldersQ.isError ? (
        <LoadError error={foldersQ.error} onRetry={() => void foldersQ.refetch()} />
      ) : (
        foldersQ.isSuccess && folders.length === 0 && <p className="set-hint">{t("emu.foldersEmpty")}</p>
      )}
      <p className="set-hint">{t("emu.foldersHint")}</p>
      {confirmDialog}
    </div>
  );
}

/** Configurações → Emuladores: cadastro com perfis, padrão por plataforma e pastas de ROMs. */
export default function EmulatorsPage({ canLeave: leaveRef }: { canLeave?: MutableRefObject<(() => Promise<boolean>) | null> }) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("emus");
  const dirtyRef = useRef(false);
  const [confirm, confirmDialog] = useConfirm();
  const canLeave = useCallback(
    async () =>
      !dirtyRef.current ||
      confirm({ title: t("emu.unsavedTitle"), message: t("emu.unsavedBody"), confirmLabel: t("common.discard") }),
    [confirm, t],
  );
  useEffect(() => {
    if (!leaveRef) return;
    leaveRef.current = canLeave;
    return () => void (leaveRef.current = null);
  }, [leaveRef, canLeave]);
  return (
    <div className="emu-page" data-testid="emulators-page">
      {confirmDialog}
      <Segmented<Tab>
        label={t("emu.tabs")}
        value={tab}
        onChange={(v) => void canLeave().then((ok) => ok && setTab(v))}
        options={[
          { value: "emus", label: t("emu.tab.emus") },
          { value: "plats", label: t("emu.tab.plats") },
          { value: "folders", label: t("emu.tab.folders") },
        ]}
      />
      <ViewSwap view={tab}>
        {tab === "emus" ? (
          <EmulatorsTab canLeave={canLeave} dirtyRef={dirtyRef} />
        ) : tab === "plats" ? (
          <PlatformsTab />
        ) : (
          <FoldersTab />
        )}
      </ViewSwap>
    </div>
  );
}

/** " · Backup: só saves" na linha da lista. */
function EmuSavesLine({ emu }: { emu: Emulator }) {
  const line = useEmuSavesLine(emu);
  return line ? <> · {line}</> : null;
}
