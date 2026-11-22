import { useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { errorText } from "../../../data/errors";
import { keys } from "../../../data/keys";
import { useT } from "../../../data/i18n";
import { getGameEdit, setArtUrl } from "../../../data/api";
import { useArtChange, useGame, useGameEdit, useRaMatch, useSaveGameEdit, useSetOverride } from "../../../data/queries";
import type { ArtKind, GameEdit, RaMatch } from "../../../data/types";
import Button from "../../../ui/Button";
import { DUR, EASE_SMOOTH } from "../../../ui/motion";
import LoadError from "../../../ui/LoadError";
import Skeleton from "../../../ui/Skeleton";
import DialogFrame from "../DialogFrame";
import MetadataDownload from "./MetadataDownload";
import Advanced from "./tabs/Advanced";
import General from "./tabs/General";
import Install from "./tabs/Install";
import Actions from "./tabs/Actions";
import Links from "./tabs/Links";
import Media from "./tabs/Media";
import Achievements from "./tabs/Achievements";
import Stores from "./tabs/Stores";
import Scripts from "./tabs/Scripts";
import { TABS, useEditDraft, type EditDraft, type TabId } from "./useEditDraft";
import "./game-edit.css";

/** Onde a edição abre quando vem do menu de botão direito. */
export interface EditOpen {
  tab?: TabId;
  /** Mídia: a busca no SteamGridDB desta arte já aberta. */
  art?: ArtKind;
  /** Abre "Baixar metadados" e já busca: os que faltam (o padrão) ou tudo de novo. */
  meta?: "missing" | "all";
}

interface SteamSync {
  value: boolean | null;
  set(on: boolean): void;
}

/** O conteúdo de cada aba. */
function tabViews(id: number, draft: EditDraft, onError: (e: unknown) => void, sync: SteamSync, ra: RaMatch | undefined, art?: ArtKind): Partial<Record<TabId, ReactNode>> {
  return {
    general: <General draft={draft} onError={onError} />,
    advanced: <Advanced draft={draft} steamSync={sync.value} onSteamSync={sync.set} />,
    media: <Media id={id} media={draft.edit.media} onError={onError} search={art} />,
    links: <Links draft={draft} />,
    install: <Install draft={draft} onError={onError} />,
    // Vale na hora, como Mídia: o mesmo jogo em várias lojas.
    stores: <Stores id={id} onError={onError} />,
    actions: <Actions draft={draft} onError={onError} />,
    scripts: <Scripts id={id} draft={draft} onError={onError} />,
    // Só aparece para jogo de emulador/recomp com login no RetroAchievements.
    achievements: ra && ra.state !== "off" ? <Achievements id={id} match={ra} onError={onError} /> : undefined,
  };
}

function Editor({
  id,
  edit,
  onClose,
  closeRequest,
  open,
}: {
  id: number;
  edit: GameEdit;
  onClose: () => void;
  closeRequest: number;
  open?: EditOpen;
}) {
  const t = useT();
  const draft = useEditDraft(edit);
  const save = useSaveGameEdit();
  const qc = useQueryClient();
  // Aplicado e sem alteração nova desde então: o rodapé avisa que está salvo.
  const [applied, setApplied] = useState(false);
  const [tab, setTab] = useState<TabId>(open?.tab ?? "general");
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
  const artChange = useArtChange();
  const [downloading, setDownloading] = useState(!!open?.meta);
  const metaBtn = useRef<HTMLButtonElement>(null);
  // Painel por cima (Baixar metadados ou Descartar?): o resto do formulário fica inerte.
  const layer = downloading || asking;
  const dirty = draft.dirty || syncChanged;
  const ra = useRaMatch(id).data;
  const views = tabViews(id, draft, onError, { value: sync, set: setSyncEdit }, ra, open?.art);
  const tabs = TABS.filter((k) => views[k]);

  // Esc, ✕ e o fundo chegam aqui: com alterações, pergunta antes de fechar.
  if (closeRequest !== seenClose) {
    setSeenClose(closeRequest);
    if (dirty) setAsking(true);
    else onClose();
  }

  // Do primeiro clique até a última arte: o ref barra o segundo Enter antes de a tela redesenhar.
  const [submitting, setSubmitting] = useState(false);
  const busy = useRef(false);

  /** Arte de "Baixar metadados": vale na hora, como na aba Mídia (que recarrega ao terminar cada uma). */
  async function applyArt(arts: [ArtKind, string][]) {
    if (busy.current) return;
    busy.current = true;
    setSubmitting(true);
    for (const [kind, url] of arts) {
      await artChange.mutateAsync({ id, run: () => setArtUrl(id, kind, url) }).catch(onError);
    }
    busy.current = false;
    setSubmitting(false);
  }

  /** Salvar fecha a tela; Aplicar (`keepOpen`) grava igual, relê o jogo como nova base e deixa a tela aberta. */
  async function submit(keepOpen = false) {
    if (busy.current) return;
    setError(null);
    const bad = tabs.find((k) => draft.errors[k].length > 0);
    if (bad) {
      setTab(bad);
      setShake((n) => n + 1);
      const first = draft.errors[bad][0];
      if (first.startsWith("terms.")) draft.setReveal(first);
      return;
    }
    const patch = draft.toPatch();
    busy.current = true;
    setSubmitting(true);
    try {
      if (syncChanged) await setOverride.mutateAsync({ id, key: "steam.sync", value: syncEdit ? null : "off" });
      if (Object.keys(patch).length > 0) await save.mutateAsync({ id, patch });
      if (!keepOpen) {
        onClose();
        return;
      }
      // A base do rascunho é a leitura nova; o jogo também, para o "Sincronizar com a Steam" não parecer alterado.
      const [fresh] = await Promise.all([
        qc.fetchQuery({ queryKey: keys.gameEdit(id), queryFn: () => getGameEdit(id), staleTime: 0 }),
        qc.refetchQueries({ queryKey: keys.game(id) }),
      ]);
      draft.rebase(fresh);
      setApplied(true);
    } catch (e) {
      onError(e);
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  return (
    <form
      className="ge-form"
      onKeyDown={(e) => {
        // Ctrl+S aplica sem fechar.
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          if (!layer && dirty) void submit(true);
          return;
        }
        // Esc fecha só a camada de cima (Baixar metadados ou Descartar?), não a edição inteira.
        if (e.key !== "Escape" || !layer) return;
        e.stopPropagation();
        e.preventDefault();
        if (asking) setAsking(false);
        else {
          setDownloading(false);
          requestAnimationFrame(() => metaBtn.current?.focus());
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div
        className="ge-tabs"
        role="tablist"
        aria-label={t("edit.title")}
        inert={layer || undefined}
        onKeyDown={(e) => {
          // Abas pelo padrão: setas, Home e End trocam e levam o foco (guia 1.8.4).
          const i = tabs.indexOf(tab);
          const n =
            e.key === "ArrowRight" ? (i + 1) % tabs.length
            : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length
            : e.key === "Home" ? 0
            : e.key === "End" ? tabs.length - 1
            : -1;
          if (n < 0) return;
          e.preventDefault();
          setTab(tabs[n]);
          document.getElementById(`ge-tab-${tabs[n]}`)?.focus();
        }}
      >
        {tabs.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            id={`ge-tab-${k}`}
            tabIndex={tab === k ? 0 : -1}
            aria-selected={tab === k}
            aria-controls="ge-panel"
            className="ge-tab mono"
            onClick={() => setTab(k)}
          >
            {t(`gameEdit.tab.${k}`)}
            {draft.errors[k].length > 0 && (
              <>
                <span className="ge-dot" aria-hidden />
                <span className="sr-only">, {t("gameEdit.tabHasError")}</span>
              </>
            )}
            {tab === k && <motion.span layoutId="ge-underline" className="ge-underline" transition={{ duration: DUR.fast, ease: EASE_SMOOTH }} />}
          </button>
        ))}
      </div>
      <div className="ge-panel-wrap" inert={layer || undefined}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            id="ge-panel"
            role="tabpanel"
            aria-labelledby={`ge-tab-${tab}`}
            className={`ge-panel${shake ? " ge-shake" : ""}`}
            data-shake={shake}
            initial={{ opacity: 0, x: 8 }}
            animate={{ opacity: 1, x: 0, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
            exit={{ opacity: 0, x: -8, transition: { duration: DUR.quick } }}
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
      <div className="ge-bar" inert={layer || undefined}>
        <Button
          ref={metaBtn}
          variant="outline"
          className="edit-btn"
          disabled={submitting}
          onClick={() => setDownloading(true)}
        >
          {t("gameEdit.meta.open")}
        </Button>
        <span className="ge-bar-gap" />
        {applied && !dirty && (
          <span className="dialog-note" role="status">
            {t("gameEdit.applied")}
          </span>
        )}
        <Button variant="outline" className="edit-btn" onClick={() => (dirty ? setAsking(true) : onClose())}>
          {t("common.cancel")}
        </Button>
        <Button
          variant="outline"
          className="edit-btn"
          disabled={submitting || !dirty}
          title={dirty ? undefined : t("gameEdit.applyNothing")}
          onClick={() => void submit(true)}
        >
          {t("common.apply")}
        </Button>
        <Button type="submit" className="edit-btn edit-primary" disabled={submitting}>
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
            onArts={(arts) => void applyArt(arts)}
            auto={open?.meta}
            onClose={() => {
              setDownloading(false);
              requestAnimationFrame(() => metaBtn.current?.focus());
            }}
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
  open,
}: {
  id: number;
  onClose: () => void;
  open?: EditOpen;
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
          closeRequest={closeRequest}
          open={open}
        />
      ) : edit.isPending ? (
        <Skeleton height={160} />
      ) : (
        <LoadError error={edit.error} onRetry={() => void edit.refetch()} />
      )}
    </DialogFrame>
  );
}
