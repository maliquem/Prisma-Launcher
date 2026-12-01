import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { pickExe, pickFile } from "../../../../data/api";
import { useT } from "../../../../data/i18n";
import type { Action, Companion, LaunchSpec, Tracking } from "../../../../data/types";
import Button from "../../../../ui/Button";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from "../../../../ui/icons";
import { DUR, EASE_SMOOTH } from "../../../../ui/motion";
import { ProfileSelect } from "../../../emulators/parts";
import { launchToForm, parseLaunchInput, type LaunchInput } from "../../launchSpec";
import Field from "../Field";
import HelpPopover from "../HelpPopover";
import type { EditDraft } from "../useEditDraft";
import { useRows } from "../useRows";

const TRACKING: Tracking[] = ["default", "folder", "process", "none"];
const ROW_MOTION = {
  layout: true,
  initial: { opacity: 0, scale: 0.97 },
  animate: { opacity: 1, scale: 1, transition: { duration: DUR.fast, ease: EASE_SMOOTH } },
  exit: { opacity: 0, transition: { duration: DUR.quick } },
} as const;

const EMPTY_FORM: Required<LaunchInput> = { kind: "uri", uri: "", path: "", args: "", workdir: "" };

/** A ação da loja (override `launch`), no formulário de antes. */
function IntegrationLaunch({ draft }: { draft: EditDraft }) {
  const t = useT();
  const launch = draft.draft.launch;
  const [form, setForm] = useState(() => (launch ? launchToForm(launch) : EMPTY_FORM));
  // "Voltar ao original" troca o `launch` do rascunho por fora: o formulário acompanha e o erro some.
  const own = useRef(false);
  const { set } = draft;
  useEffect(() => {
    if (own.current) {
      own.current = false;
      return;
    }
    setForm(launch ? launchToForm(launch) : EMPTY_FORM);
    set("launchError", null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando o `launch` muda
  }, [launch]);

  const change = (p: Partial<LaunchInput>) => {
    const next = { ...form, ...p };
    setForm(next);
    const r = parseLaunchInput(next);
    if ("error" in r) {
      draft.set("launchError", r.error);
    } else {
      const spec = JSON.parse(r.json) as LaunchSpec;
      own.current = true;
      draft.merge({ launch: spec, launchError: null });
    }
  };
  const err = draft.draft.launchError;

  return (
    <Field label={t("gameEdit.actions.integration")} draft={draft} path="launch" error={!!err} wide>
      <div className="edit-inline edit-radios" role="radiogroup" aria-label={t("edit.launch")}>
        {(["uri", "exe"] as const).map((k) => (
          <label key={k} className="edit-check">
            <input type="radio" name="ge-launch-kind" checked={form.kind === k} onChange={() => change({ kind: k })} />
            <span className="mono">{t(k === "uri" ? "edit.launchUri" : "edit.launchExe")}</span>
          </label>
        ))}
      </div>
      {form.kind === "uri" ? (
        <input aria-label={t("edit.uri")} aria-invalid={!!err || undefined} value={form.uri} onChange={(e) => change({ uri: e.target.value })} />
      ) : (
        <div className="ge-launch-exe">
          <input aria-label={t("edit.exePath")} aria-invalid={!!err || undefined} value={form.path} onChange={(e) => change({ path: e.target.value })} />
          <input aria-label={t("edit.args")} placeholder={t("edit.args")} value={form.args} onChange={(e) => change({ args: e.target.value })} />
          <input aria-label={t("edit.workdir")} placeholder={t("edit.workdir")} value={form.workdir} onChange={(e) => change({ workdir: e.target.value })} />
        </div>
      )}
      {err && (
        <p className="dialog-error" role="alert">
          {t(`edit.launchError.${err}`)}
        </p>
      )}
    </Field>
  );
}

/**
 * Jogo de ROM: a integração é a ROM e a plataforma; o emulador se escolhe nas ações ou no padrão. Jogo de vários
 * discos: a lista deles, na ordem da troca de disco no emulador (o primeiro é a ROM; o `.m3u` sai dela ao jogar).
 */
function RomLaunch({ draft, onError }: { draft: EditDraft; onError(e: unknown): void }) {
  const t = useT();
  const launch = draft.draft.launch;
  const discs = launch?.kind === "emulator" ? (launch.discs ?? []) : [];
  const rows = useRows(discs, (v) => launch?.kind === "emulator" && draft.set("launch", { ...launch, rom: v[0] ?? launch.rom, discs: v }));
  if (launch?.kind !== "emulator") return null;
  const add = () => pickFile().then((p) => p && rows.add(p), onError);
  return (
    <>
      <Field label={t("gameEdit.actions.integration")} draft={draft} path="launch" wide>
        <p className="dialog-note mono">
          {launch.platform} · {launch.rom}
        </p>
      </Field>
      {discs.length > 0 && (
        <>
          <h3 className="ge-sub mono">{t("gameEdit.discs.title")}</h3>
          <p className="dialog-note">{t("gameEdit.discs.hint")}</p>
          <ul className="ge-list" aria-label={t("gameEdit.discs.title")}>
            <AnimatePresence initial={false}>
              {discs.map((d, i) => {
                const label = t("gameEdit.discs.item", { n: i + 1 });
                return (
                  <motion.li key={rows.keys[i]} className="ge-card" {...ROW_MOTION}>
                    <div className="ge-card-row">
                      <span className="ge-disc-n mono">{label}</span>
                      <span className="ge-disc-path mono" title={d}>
                        {d}
                      </span>
                      {/* O último disco não sai: um jogo de ROM sempre tem um arquivo. */}
                      <MoveButtons i={i} n={discs.length} label={label} move={rows.move} remove={discs.length > 1 ? rows.remove : undefined} why={t("gameEdit.discs.last")} />
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
          <Button variant="outline" className="edit-btn" onClick={add}>
            {t("gameEdit.discs.add")}
          </Button>
        </>
      )}
    </>
  );
}

/** Sem `remove`, o ✕ fica desligado e `why` diz o motivo. */
function MoveButtons({ i, n, label, move, remove, why }: { i: number; n: number; label: string; move(i: number, j: number): void; remove?(i: number): void; why?: string }) {
  const t = useT();
  return (
    <span className="edit-inline">
      <Button variant="outline" className="edit-btn" aria-label={t("gameEdit.list.up", { item: label })} disabled={i === 0} onClick={() => move(i, i - 1)}>
        <ChevronUpIcon />
      </Button>
      <Button variant="outline" className="edit-btn" aria-label={t("gameEdit.list.down", { item: label })} disabled={i === n - 1} onClick={() => move(i, i + 1)}>
        <ChevronDownIcon />
      </Button>
      <Button variant="outline" className="edit-btn" aria-label={t("gameEdit.list.remove", { item: label })} disabled={!remove} title={remove ? undefined : why} onClick={() => remove?.(i)}>
        <CloseIcon />
      </Button>
    </span>
  );
}

const NEW_ACTION: Action = { id: null, name: "", isPlay: true, kind: "file", tracking: "default", path: "", args: "", workdir: "" };
const NEW_COMPANION: Companion = { path: "", args: "", closeOnExit: true };

export default function Actions({ draft, onError }: { draft: EditDraft; onError(e: unknown): void }) {
  const t = useT();
  const d = draft.draft;
  const actions = useRows(d.actions, (v) => draft.set("actions", v));
  const companions = useRows(d.companions, (v) => draft.set("companions", v));
  // Sem rastreio, o launcher não sabe quando o jogo fecha: os companheiros marcados ficam abertos.
  const untracked = d.actions.some((a) => a.isPlay && a.tracking === "none");
  const browse = (set: (p: string) => void) => pickExe().then((p) => p && set(p), onError);

  return (
    <div className="ge-actions">
      <div className="ge-media-top">
        <label className="edit-check">
          <input type="checkbox" checked={d.includeIntegration} onChange={(e) => draft.set("includeIntegration", e.target.checked)} />
          <span>{t("gameEdit.actions.includeIntegration")}</span>
        </label>
        <HelpPopover />
      </div>
      {d.includeIntegration && (d.launch?.kind === "emulator" ? <RomLaunch draft={draft} onError={onError} /> : <IntegrationLaunch draft={draft} />)}

      <h3 className="ge-sub mono">{t("gameEdit.actions.list")}</h3>
      <ul className="ge-list">
        <AnimatePresence initial={false}>
          {d.actions.map((a, i) => {
            const label = a.name || t("gameEdit.actions.item", { n: i + 1 });
            const bad = draft.errors.actions.includes(`action${i}`);
            return (
              <motion.li key={actions.keys[i]} className="ge-card" data-invalid={bad || undefined} {...ROW_MOTION}>
                <div className="ge-card-row">
                  <input aria-label={t("gameEdit.actions.name", { n: i + 1 })} placeholder={t("gameEdit.actions.namePh")} aria-invalid={(bad && !a.name.trim()) || undefined} value={a.name} onChange={(e) => actions.edit(i, { name: e.target.value })} />
                  <select aria-label={t("gameEdit.actions.kind", { n: i + 1 })} value={a.kind} onChange={(e) => actions.edit(i, { kind: e.target.value as Action["kind"] })}>
                    <option value="file">{t("gameEdit.actions.kind.file")}</option>
                    <option value="url">{t("gameEdit.actions.kind.url")}</option>
                    <option value="emulator">{t("gameEdit.actions.kind.emulator")}</option>
                  </select>
                  <select aria-label={t("gameEdit.actions.tracking", { n: i + 1 })} value={a.tracking} onChange={(e) => actions.edit(i, { tracking: e.target.value as Tracking })}>
                    {TRACKING.map((k) => (
                      <option key={k} value={k}>
                        {t(`gameEdit.tracking.${k}`)}
                      </option>
                    ))}
                  </select>
                  <label className="edit-check">
                    <input type="checkbox" checked={a.isPlay} onChange={(e) => actions.edit(i, { isPlay: e.target.checked })} />
                    <span>{t("gameEdit.actions.isPlay")}</span>
                  </label>
                  <MoveButtons i={i} n={d.actions.length} label={label} move={actions.move} remove={actions.remove} />
                </div>
                <div className="ge-card-row">
                  <input
                    aria-label={t(a.kind === "url" ? "gameEdit.actions.url" : a.kind === "emulator" ? "gameEdit.actions.rom" : "gameEdit.actions.path", { n: i + 1 })}
                    placeholder={a.kind === "url" ? "https://" : a.kind === "emulator" ? t("gameEdit.actions.romPh") : "C:\\…\\jogo.exe"}
                    aria-invalid={(bad && !a.path.trim()) || undefined}
                    value={a.path}
                    onChange={(e) => actions.edit(i, { path: e.target.value })}
                  />
                  {a.kind === "emulator" && (
                    <>
                      <ProfileSelect
                        platform={d.launch?.kind === "emulator" ? d.launch.platform : null}
                        label={t("gameEdit.actions.profile", { n: i + 1 })}
                        value={a.profileId ?? null}
                        onChange={(v) => actions.edit(i, { profileId: v })}
                      />
                      <input aria-label={t("gameEdit.actions.extraArgs")} placeholder={t("gameEdit.actions.extraArgs")} value={a.args} onChange={(e) => actions.edit(i, { args: e.target.value })} />
                    </>
                  )}
                  {a.kind === "file" && (
                    <>
                      <Button variant="outline" className="edit-btn" onClick={() => browse((p) => actions.edit(i, { path: p }))}>
                        {t("gameEdit.choose")}
                      </Button>
                      <input aria-label={t("edit.args")} placeholder={t("edit.args")} value={a.args} onChange={(e) => actions.edit(i, { args: e.target.value })} />
                      <input aria-label={t("edit.workdir")} placeholder={t("edit.workdir")} value={a.workdir} onChange={(e) => actions.edit(i, { workdir: e.target.value })} />
                    </>
                  )}
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
      <Button variant="outline" className="edit-btn" onClick={() => actions.add(NEW_ACTION)}>
        {t("gameEdit.actions.add")}
      </Button>

      <h3 className="ge-sub mono">{t("gameEdit.companions.title")}</h3>
      <p className="dialog-note">{t("gameEdit.companions.hint")}</p>
      <ul className="ge-list">
        <AnimatePresence initial={false}>
          {d.companions.map((c, i) => {
            const label = t("gameEdit.companions.item", { n: i + 1 });
            const bad = draft.errors.actions.includes(`companion${i}`);
            return (
              <motion.li key={companions.keys[i]} className="ge-card" data-invalid={bad || undefined} {...ROW_MOTION}>
                <div className="ge-card-row">
                  <input aria-label={t("gameEdit.companions.path", { n: i + 1 })} placeholder="C:\\…\\app.exe" aria-invalid={bad || undefined} value={c.path} onChange={(e) => companions.edit(i, { path: e.target.value })} />
                  <Button variant="outline" className="edit-btn" onClick={() => browse((p) => companions.edit(i, { path: p }))}>
                    {t("gameEdit.choose")}
                  </Button>
                  <input aria-label={t("edit.args")} placeholder={t("edit.args")} value={c.args} onChange={(e) => companions.edit(i, { args: e.target.value })} />
                  <MoveButtons i={i} n={d.companions.length} label={label} move={companions.move} remove={companions.remove} />
                </div>
                <div className="ge-card-row">
                  <label className="edit-check">
                    <input type="checkbox" checked={c.closeOnExit} onChange={(e) => companions.edit(i, { closeOnExit: e.target.checked })} />
                    <span>{t("gameEdit.companions.closeOnExit")}</span>
                  </label>
                  {c.closeOnExit && untracked && (
                    <span className="ge-warn" role="note">
                      {t("gameEdit.companions.untracked")}
                    </span>
                  )}
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
      <Button variant="outline" className="edit-btn" onClick={() => companions.add(NEW_COMPANION)}>
        {t("gameEdit.companions.add")}
      </Button>
    </div>
  );
}
