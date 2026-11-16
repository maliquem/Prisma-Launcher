import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { errorText } from "../../../data/errors";
import { useT } from "../../../data/i18n";
import { setArtUrl } from "../../../data/api";
import { useArtChange, useGame, useGameEdit, useSaveGameEdit, useSetOverride } from "../../../data/queries";
import type { ArtKind, GameEdit } from "../../../data/types";
import Button from "../../../ui/Button";
import { DUR, EASE_SMOOTH } from "../../../ui/motion";
import Skeleton from "../../../ui/Skeleton";
import DialogFrame from "../DialogFrame";
import MetadataDownload from "./MetadataDownload";
import Advanced from "./tabs/Advanced";
import General from "./tabs/General";
import Install from "./tabs/Install";
import Actions from "./tabs/Actions";
import Links from "./tabs/Links";
import Media from "./tabs/Media";
import Scripts from "./tabs/Scripts";
import { TABS, useEditDraft, type EditDraft, type TabId } from "./useEditDraft";
import "./game-edit.css";

interface SteamSync {
  value: boolean | null;
  set(on: boolean): void;
}

/** O conteúdo de cada aba. */
function tabViews(id: number, draft: EditDraft, onError: (e: unknown) => void, sync: SteamSync): Partial<Record<TabId, ReactNode>> {
  return {
    general: <General draft={draft} onError={onError} />,
    advanced: <Advanced draft={draft} steamSync={sync.value} onSteamSync={sync.set} />,
    media: <Media id={id} media={draft.edit.media} onError={onError} />,
    links: <Links draft={draft} />,
    install: <Install draft={draft} onError={onError} />,
    actions: <Actions draft={draft} onError={onError} />,
    scripts: <Scripts id={id} draft={draft} onError={onError} />,
  };
}

function Editor({
  id,
  edit,
  onClose,
  onChooseMetadata,
  closeRequest,
}: {
  id: number;
  edit: GameEdit;
  onClose: () => void;
  onChooseMetadata: () => void;
  closeRequest: number;
}) {
  const t = useT();
  const draft = useEditDraft(edit);
  const save = useSaveGameEdit();
  const [tab, setTab] = useState<TabId>("general");
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const [asking, setAsking] = useState(false);
  const [seenClose, setSeenClose] = useState(closeRequest);
  const onError = (e: unknown) => setError(errorText(e));
  // "Sincronizar com a Steam" é um override à parte: `null` enquanto não há jogo da Steam carregado.
  const game = useGame(id).data;
  const syncSaved = game && edit.advanced.source === "steam" ? game.overrides["steam.sync"] === undefined : null;
  const [syncEdit, setSyncEdit] = useState<boolean | null>(null);
  const sync = syncEdit ?? syncSaved;
  const syncChanged = syncSaved !== null && syncEdit !== null && syncEdit !== syncSaved;
  const setOverride = useSetOverride();
  // Arte vinda de "Baixar metadados": só baixa no Salvar.
  const [pendingArt, setPendingArt] = useState<Partial<Record<ArtKind, string>>>({});
  const artChange = useArtChange();
  const [downloading, setDownloading] = useState(false);
  const dirty = draft.dirty || syncChanged || Object.keys(pendingArt).length > 0;
  const views = tabViews(id, draft, onError, { value: sync, set: setSyncEdit });
  const tabs = TABS.filter((k) => views[k]);

  // Esc, ✕ e o fundo chegam aqui: com alterações, pergunta antes de fechar.
  if (closeRequest !== seenClose) {
    setSeenClose(closeRequest);
    if (dirty) setAsking(true);
    else onClose();
  }

  async function submit() {
    setError(null);
    const bad = tabs.find((k) => draft.errors[k].length > 0);
    if (bad) {
      setTab(bad);
      setShake((n) => n + 1);
      return;
    }
    const patch = draft.toPatch();
    try {
      if (syncChanged) await setOverride.mutateAsync({ id, key: "steam.sync", value: syncEdit ? null : "off" });
      if (Object.keys(patch).length > 0) await save.mutateAsync({ id, patch });
      for (const [kind, url] of Object.entries(pendingArt)) {
        await artChange.mutateAsync({ id, run: () => setArtUrl(id, kind as ArtKind, url) });
      }
      onClose();
    } catch (e) {
      onError(e);
    }
  }

  return (
    <form
      className="ge-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="ge-tabs" role="tablist" aria-label={t("edit.title")}>
        {tabs.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            id={`ge-tab-${k}`}
            aria-selected={tab === k}
            aria-controls="ge-panel"
            className="ge-tab mono"
            onClick={() => setTab(k)}
          >
            {t(`gameEdit.tab.${k}`)}
            {draft.errors[k].length > 0 && <span className="ge-dot" aria-label={t("gameEdit.tabHasError")} />}
            {tab === k && <motion.span layoutId="ge-underline" className="ge-underline" transition={{ duration: DUR.fast, ease: EASE_SMOOTH }} />}
          </button>
        ))}
      </div>
      <div className="ge-panel-wrap">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            id="ge-panel"
            role="tabpanel"
            aria-labelledby={`ge-tab-${tab}`}
            className={`ge-panel${shake ? " ge-shake" : ""}`}
            data-shake={shake}
            initial={{ opacity: 0, x: 8, filter: "blur(3px)" }}
            animate={{ opacity: 1, x: 0, filter: "blur(0px)", transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
            exit={{ opacity: 0, x: -8, filter: "blur(3px)", transition: { duration: DUR.quick } }}
            onAnimationEnd={() => setShake(0)}
          >
            {views[tab]}
          </motion.div>
        </AnimatePresence>
      </div>

      {error && (
        <p className="dialog-error" role="alert" data-testid="edit-error">
          {error}
        </p>
      )}
      <div className="ge-bar">
        <Button
          variant="outline"
          className="edit-btn"
          onClick={() => setDownloading(true)}
        >
          {t("gameEdit.meta.open")}
        </Button>
        <span className="ge-bar-gap" />
        <Button variant="outline" className="edit-btn" onClick={() => (dirty ? setAsking(true) : onClose())}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" className="edit-btn edit-primary" disabled={save.isPending}>
          {t("common.save")}
        </Button>
      </div>

      <AnimatePresence>
        {downloading && (
          <MetadataDownload
            key="meta"
            id={id}
            draft={draft}
            steam={edit.advanced.source === "steam"}
            onArt={(kind, url) => setPendingArt((a) => ({ ...a, [kind]: url }))}
            onChooseCandidates={onChooseMetadata}
            onClose={() => setDownloading(false)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {asking && (
          <motion.div
            className="ge-confirm"
            role="alertdialog"
            aria-label={t("gameEdit.discardTitle")}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: DUR.quick } }}
            exit={{ opacity: 0, transition: { duration: DUR.quick } }}
          >
            <div className="ge-confirm-box">
              <p>{t("gameEdit.discardTitle")}</p>
              <div className="edit-inline">
                <Button variant="outline" className="edit-btn" data-autofocus onClick={() => setAsking(false)}>
                  {t("gameEdit.keepEditing")}
                </Button>
                <Button className="edit-btn" onClick={onClose}>
                  {t("gameEdit.discard")}
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </form>
  );
}

/** Editar jogo: abas, rascunho e Salvar (spec 5B §10). */
export default function GameEditDialog({
  id,
  onClose,
  onChooseMetadata,
}: {
  id: number;
  onClose: () => void;
  onChooseMetadata: (id: number) => void;
}) {
  const t = useT();
  const edit = useGameEdit(id);
  const [closeRequest, setCloseRequest] = useState(0);
  return (
    <DialogFrame
      title={t("edit.title")}
      onClose={() => (edit.data ? setCloseRequest((n) => n + 1) : onClose())}
      className="ge-dialog"
      ready={!!edit.data}
      testId="edit-dialog"
    >
      {edit.data ? (
        <Editor
          id={id}
          edit={edit.data}
          onClose={onClose}
          onChooseMetadata={() => onChooseMetadata(id)}
          closeRequest={closeRequest}
        />
      ) : edit.isPending ? (
        <Skeleton height={160} />
      ) : (
        <p className="dialog-error" role="alert">
          {errorText(edit.error)}
        </p>
      )}
    </DialogFrame>
  );
}
