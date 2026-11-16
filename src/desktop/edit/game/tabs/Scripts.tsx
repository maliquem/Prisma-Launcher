import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { testScript } from "../../../../data/api";
import { useT } from "../../../../data/i18n";
import type { ScriptRun, Stage } from "../../../../data/types";
import Button from "../../../../ui/Button";
import { DUR, EASE_SMOOTH } from "../../../../ui/motion";
import HelpPopover from "../HelpPopover";
import type { EditDraft } from "../useEditDraft";

export const STAGES: Stage[] = ["pre", "post_start", "post_exit"];

/** Saída de "Testar script": código, tempo esgotado e o texto. */
export function ScriptOutput({ run }: { run: ScriptRun }) {
  const t = useT();
  return (
    <motion.div
      className="ge-script-out"
      role="status"
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
      exit={{ opacity: 0, transition: { duration: DUR.quick } }}
    >
      <p className="mono" data-ok={run.code === 0 || undefined}>
        {run.timedOut ? t("gameEdit.scripts.timedOut") : t("gameEdit.scripts.code", { code: String(run.code ?? "—") })}
      </p>
      <pre>{run.output || t("gameEdit.scripts.noOutput")}</pre>
    </motion.div>
  );
}

function StageEditor({ id, draft, stage, onError }: { id: number; draft: EditDraft; stage: Stage; onError(e: unknown): void }) {
  const t = useT();
  const script = draft.draft.scripts[stage];
  const [run, setRun] = useState<ScriptRun | null>(null);
  const [testing, setTesting] = useState(false);
  const set = (p: Partial<typeof script>) => draft.set("scripts", { ...draft.draft.scripts, [stage]: { ...script, ...p } });
  const label = t(`gameEdit.scripts.${stage}`);
  const fieldId = `ge-script-${stage}`;

  async function test() {
    setTesting(true);
    try {
      setRun(await testScript(id, stage, script.body));
    } catch (e) {
      onError(e);
    } finally {
      setTesting(false);
    }
  }

  return (
    <section className="ge-field ge-wide">
      <div className="ge-label">
        <label className="mono" htmlFor={fieldId}>
          {label}
        </label>
      </div>
      <textarea
        id={fieldId}
        className="mono ge-code"
        rows={5}
        spellCheck={false}
        value={script.body}
        onChange={(e) => set({ body: e.target.value })}
      />
      <div className="edit-inline">
        <label className="edit-check">
          <input type="checkbox" checked={script.runGlobal} onChange={(e) => set({ runGlobal: e.target.checked })} />
          <span>{t("gameEdit.scripts.runGlobal")}</span>
        </label>
        <span className="ge-bar-gap" />
        <Button variant="outline" className="edit-btn" disabled={testing || !script.body.trim()} onClick={() => void test()}>
          {testing ? t("gameEdit.scripts.testing") : t("gameEdit.scripts.test")}
        </Button>
      </div>
      <AnimatePresence>{run && <ScriptOutput key="out" run={run} />}</AnimatePresence>
    </section>
  );
}

export default function Scripts({ id, draft, onError }: { id: number; draft: EditDraft; onError(e: unknown): void }) {
  const t = useT();
  return (
    <div className="ge-grid">
      <div className="ge-media-top ge-wide">
        <p className="dialog-note">{t("gameEdit.scripts.hint")}</p>
        <HelpPopover />
      </div>
      {STAGES.map((s) => (
        <StageEditor key={s} id={id} draft={draft} stage={s} onError={onError} />
      ))}
    </div>
  );
}
