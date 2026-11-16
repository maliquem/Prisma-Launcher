import { useState } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import {
  useAddToCollection,
  useCollections,
  useCreateCollection,
  useDeleteCollection,
  useGame,
  useRemoveFromCollection,
  useRenameCollection,
  useSetFavorite,
  useSetHidden,
  useSetOverride,
  useTagGame,
  useTags,
  useUntagGame,
} from "../../data/queries";
import type { GameDetail, LaunchSpec } from "../../data/types";
import Button from "../../ui/Button";
import Skeleton from "../../ui/Skeleton";
import DialogFrame from "./DialogFrame";
import {
  ART_PROVIDERS,
  TEXT_PROVIDERS,
  launchToForm,
  parseLaunchInput,
  type LaunchInput,
} from "./launchSpec";

type LaunchForm = Required<LaunchInput>;

function initialLaunch(g: GameDetail): LaunchForm {
  const raw = g.overrides.launch;
  if (raw) {
    try {
      return launchToForm(JSON.parse(raw) as LaunchSpec);
    } catch {
      /* override ilegível: cai no comando atual */
    }
  }
  return launchToForm(g.launch);
}

/** Tags: chips com remover e campo com sugestões. Cada mudança vale na hora. */
function TagsField({ game, onError }: { game: GameDetail; onError: (e: unknown) => void }) {
  const t = useT();
  const all = useTags();
  const tag = useTagGame();
  const untag = useUntagGame();
  const [text, setText] = useState("");
  const suggestions = (all.data ?? []).filter((x) => !game.tags.includes(x));

  function add() {
    const name = text.trim();
    if (!name) return;
    setText("");
    tag.mutate({ id: game.id, name }, { onError });
  }
  return (
    <fieldset className="edit-field">
      <legend className="mono">{t("edit.tags")}</legend>
      <div className="chip-list">
        {game.tags.map((name) => (
          <span key={name} className="tag-chip mono">
            {name}
            <button
              type="button"
              aria-label={t("edit.tagRemove", { tag: name })}
              onClick={() => untag.mutate({ id: game.id, name }, { onError })}
            >
              ✕
            </button>
          </span>
        ))}
      </div>
      <div className="edit-inline">
        <input
          type="text"
          list="edit-tag-suggestions"
          aria-label={t("edit.tagAdd")}
          placeholder={t("edit.tagAdd")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <datalist id="edit-tag-suggestions">
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <Button variant="outline" className="edit-btn" onClick={add} disabled={!text.trim()}>
          {t("edit.tagAddButton")}
        </Button>
      </div>
    </fieldset>
  );
}

/** Coleções: marcar, criar, renomear e apagar. Cada mudança vale na hora. */
function CollectionsField({ game, onError }: { game: GameDetail; onError: (e: unknown) => void }) {
  const t = useT();
  const cols = useCollections();
  const add = useAddToCollection();
  const remove = useRemoveFromCollection();
  const create = useCreateCollection();
  const rename = useRenameCollection();
  const del = useDeleteCollection();
  const [fresh, setFresh] = useState("");
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);

  function createNew() {
    const name = fresh.trim();
    if (!name) return;
    create.mutate(name, {
      onSuccess: () => setFresh(""),
      onError,
    });
  }
  function commitRename() {
    if (!renaming) return;
    const name = renaming.name.trim();
    const current = cols.data?.find((c) => c.id === renaming.id)?.name;
    if (!name || name === current) {
      setRenaming(null);
      return;
    }
    rename.mutate(
      { id: renaming.id, name },
      { onSuccess: () => setRenaming(null), onError },
    );
  }

  return (
    <fieldset className="edit-field">
      <legend className="mono">{t("edit.collections")}</legend>
      {(cols.data ?? []).length === 0 && (
        <p className="dialog-note mono">{t("edit.collectionsEmpty")}</p>
      )}
      <ul className="edit-collections">
        {(cols.data ?? []).map((c) => {
          const member = game.collections.includes(c.id);
          return (
            <li key={c.id}>
              {renaming?.id === c.id ? (
                <input
                  type="text"
                  aria-label={t("edit.collectionRename", { name: c.name })}
                  value={renaming.name}
                  onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitRename();
                    } else if (e.key === "Escape") {
                      e.stopPropagation();
                      setRenaming(null);
                    }
                  }}
                  onBlur={commitRename}
                  autoFocus
                />
              ) : (
                <label className="edit-check">
                  <input
                    type="checkbox"
                    checked={member}
                    onChange={() =>
                      (member ? remove : add).mutate(
                        { id: c.id, gameId: game.id },
                        { onError },
                      )
                    }
                  />
                  <span>{c.name}</span>
                  <span className="mono edit-count">{c.gameCount}</span>
                </label>
              )}
              <span className="edit-row-actions">
                <button
                  type="button"
                  className="edit-link mono"
                  aria-label={t("edit.collectionRename", { name: c.name })}
                  onClick={() => setRenaming({ id: c.id, name: c.name })}
                >
                  {t("edit.rename")}
                </button>
                {confirmDel === c.id ? (
                  <button
                    type="button"
                    className="edit-link edit-danger mono"
                    onClick={() => {
                      setConfirmDel(null);
                      del.mutate(c.id, { onError });
                    }}
                  >
                    {t("edit.collectionDeleteConfirm")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="edit-link mono"
                    aria-label={t("edit.collectionDelete", { name: c.name })}
                    onClick={() => setConfirmDel(c.id)}
                  >
                    {t("edit.delete")}
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="edit-inline">
        <input
          type="text"
          aria-label={t("edit.collectionNew")}
          placeholder={t("edit.collectionNew")}
          value={fresh}
          onChange={(e) => setFresh(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              createNew();
            }
          }}
        />
        <Button variant="outline" className="edit-btn" onClick={createNew} disabled={!fresh.trim()}>
          {t("edit.collectionCreate")}
        </Button>
      </div>
    </fieldset>
  );
}

function EditForm({
  game,
  onClose,
  onChooseMetadata,
}: {
  game: GameDetail;
  onClose: () => void;
  onChooseMetadata: () => void;
}) {
  const t = useT();
  const setOverride = useSetOverride();
  const favorite = useSetFavorite();
  const hidden = useSetHidden();

  const [name, setName] = useState(game.name);
  const [launch, setLaunch] = useState<LaunchForm>(() => initialLaunch(game));
  const [launchError, setLaunchError] = useState<string | null>(null);
  // Treme a cada erro novo; a classe sai no fim da animação para poder tremer de novo.
  const [shake, setShake] = useState(false);
  const shakeProps = {
    className: shake ? "shake" : undefined,
    onAnimationEnd: () => setShake(false),
  };
  /** Marcado: o Salvar remove o override de comando (o original não é conhecido pela interface). */
  const [restore, setRestore] = useState(false);
  /** Marcado: o Salvar remove o override de nome e volta o nome importado. */
  const [restoreName, setRestoreName] = useState(false);
  const [prefText, setPrefText] = useState(game.overrides["pref.text"] ?? "");
  const [prefArt, setPrefArt] = useState(game.overrides["pref.art"] ?? "");
  const [steamSync, setSteamSync] = useState(game.overrides["steam.sync"] === undefined);
  const [platform, setPlatform] = useState(game.overrides.platform ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const onError = (e: unknown) => setError(errorText(e));
  const fav = favorite.isPending && favorite.variables ? favorite.variables.on : game.favorite;
  const hid = hidden.isPending && hidden.variables ? hidden.variables.on : game.hidden;
  const setL = (p: Partial<LaunchForm>) => {
    setLaunchError(null);
    setLaunch((l) => ({ ...l, ...p }));
  };

  async function save() {
    setError(null);
    setLaunchError(null);
    const start = initialLaunch(game);
    const launchChanged = !restore && JSON.stringify(launch) !== JSON.stringify(start);
    let launchJson: string | null = null;
    if (launchChanged) {
      const r = parseLaunchInput(launch);
      if ("error" in r) {
        setLaunchError(t(`edit.launchError.${r.error}`));
        setShake(true);
        return;
      }
      launchJson = r.json;
    }
    setSaving(true);
    try {
      const trimmed = name.trim();
      if (restoreName) {
        await setOverride.mutateAsync({ id: game.id, key: "name", value: null });
      } else if (trimmed !== game.name) {
        await setOverride.mutateAsync({ id: game.id, key: "name", value: trimmed === "" ? null : trimmed });
      }
      if (restore) {
        await setOverride.mutateAsync({ id: game.id, key: "launch", value: null });
      } else if (launchJson !== null) {
        await setOverride.mutateAsync({ id: game.id, key: "launch", value: launchJson });
      }
      if (prefText !== (game.overrides["pref.text"] ?? "")) {
        await setOverride.mutateAsync({ id: game.id, key: "pref.text", value: prefText || null });
      }
      if (prefArt !== (game.overrides["pref.art"] ?? "")) {
        await setOverride.mutateAsync({ id: game.id, key: "pref.art", value: prefArt || null });
      }
      if (platform.trim() !== (game.overrides.platform ?? "")) {
        await setOverride.mutateAsync({ id: game.id, key: "platform", value: platform.trim() || null });
      }
      if (steamSync !== (game.overrides["steam.sync"] === undefined)) {
        await setOverride.mutateAsync({ id: game.id, key: "steam.sync", value: steamSync ? null : "off" });
      }
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="edit-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="edit-field">
        <label className="mono" htmlFor="edit-name">
          {t("edit.name")}
        </label>
        <div className="edit-inline">
          <input
            id="edit-name"
            type="text"
            value={name}
            disabled={restoreName}
            onChange={(e) => setName(e.target.value)}
          />
          {game.overrides.name !== undefined && (
            <button
              type="button"
              className="edit-link mono"
              aria-pressed={restoreName}
              onClick={() => setRestoreName((r) => !r)}
            >
              {restoreName ? t("edit.nameKeep") : t("edit.nameRestore")}
            </button>
          )}
        </div>
        {restoreName ? (
          <p className="dialog-note" role="status" data-testid="name-restore-note">
            {t("edit.nameRestoreNote", { name: game.importedName })}
          </p>
        ) : (
          <p className="dialog-note">{t("edit.nameHint")}</p>
        )}
      </div>

      <div className="edit-field">
        <label className="mono" htmlFor="edit-platform">
          {t("edit.platform")}
        </label>
        <input
          id="edit-platform"
          type="text"
          value={platform}
          placeholder={game.text.platforms ?? ""}
          onChange={(e) => setPlatform(e.target.value)}
        />
        <p className="dialog-note">{t("edit.platformHint")}</p>
      </div>

      <fieldset className="edit-field">
        <legend className="mono">{t("edit.launch")}</legend>
        <div className="edit-inline edit-radios" role="radiogroup" aria-label={t("edit.launch")}>
          {(["uri", "exe"] as const).map((k) => (
            <label key={k} className="edit-check">
              <input
                type="radio"
                name="launch-kind"
                checked={launch.kind === k}
                onChange={() => setL({ kind: k })}
              />
              <span className="mono">{t(k === "uri" ? "edit.launchUri" : "edit.launchExe")}</span>
            </label>
          ))}
        </div>
        {launch.kind === "uri" ? (
          <input
            type="text"
            aria-label={t("edit.uri")}
            aria-invalid={launchError !== null}
            aria-describedby={launchError ? "edit-launch-error" : undefined}
            {...shakeProps}
            value={launch.uri}
            disabled={restore}
            onChange={(e) => setL({ uri: e.target.value })}
          />
        ) : (
          <>
            <input
              type="text"
              aria-label={t("edit.exePath")}
              aria-invalid={launchError !== null}
              aria-describedby={launchError ? "edit-launch-error" : undefined}
              {...shakeProps}
              placeholder={t("edit.exePath")}
              value={launch.path}
              disabled={restore}
              onChange={(e) => setL({ path: e.target.value })}
            />
            <input
              type="text"
              aria-label={t("edit.args")}
              placeholder={t("edit.args")}
              value={launch.args}
              disabled={restore}
              onChange={(e) => setL({ args: e.target.value })}
            />
            <input
              type="text"
              aria-label={t("edit.workdir")}
              placeholder={t("edit.workdir")}
              value={launch.workdir}
              disabled={restore}
              onChange={(e) => setL({ workdir: e.target.value })}
            />
          </>
        )}
        {launchError && (
          <p id="edit-launch-error" className="dialog-error" role="alert">
            {launchError}
          </p>
        )}
        {restore && (
          <p className="dialog-note" role="status" data-testid="launch-restore-note">
            {t("edit.launchRestoreNote")}
          </p>
        )}
        {game.overrides.launch && (
          <button
            type="button"
            className="edit-link mono"
            aria-pressed={restore}
            onClick={() => {
              setLaunchError(null);
              setRestore((r) => !r);
            }}
          >
            {restore ? t("edit.launchKeep") : t("edit.launchRestore")}
          </button>
        )}
      </fieldset>

      <div className="edit-pair">
        <div className="edit-field">
          <label className="mono" htmlFor="edit-pref-text">
            {t("edit.prefText")}
          </label>
          <select id="edit-pref-text" value={prefText} onChange={(e) => setPrefText(e.target.value)}>
            <option value="">{t("edit.prefAuto")}</option>
            {TEXT_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {t(`provider.${p}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="edit-field">
          <label className="mono" htmlFor="edit-pref-art">
            {t("edit.prefArt")}
          </label>
          <select id="edit-pref-art" value={prefArt} onChange={(e) => setPrefArt(e.target.value)}>
            <option value="">{t("edit.prefAuto")}</option>
            {ART_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {t(`provider.${p}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {game.source === "steam" && (
        <div className="edit-field">
          <label className="edit-check">
            <input
              type="checkbox"
              checked={steamSync}
              aria-describedby="edit-steam-sync-hint"
              onChange={(e) => setSteamSync(e.target.checked)}
            />
            <span>{t("edit.steamSync")}</span>
          </label>
          <p id="edit-steam-sync-hint" className="dialog-note">
            {t("edit.steamSyncHint")}
          </p>
        </div>
      )}

      <TagsField game={game} onError={onError} />
      <CollectionsField game={game} onError={onError} />

      <div className="edit-inline edit-flags">
        <label className="edit-check">
          <input
            type="checkbox"
            checked={fav}
            onChange={() => favorite.mutate({ id: game.id, on: !fav }, { onError })}
          />
          <span>{t("edit.favorite")}</span>
        </label>
        <label className="edit-check">
          <input
            type="checkbox"
            checked={hid}
            onChange={() => hidden.mutate({ id: game.id, on: !hid }, { onError })}
          />
          <span>{t("edit.hidden")}</span>
        </label>
        <Button
          variant="outline"
          className="edit-btn"
          data-attention={game.metadataState === "needs_confirm"}
          onClick={onChooseMetadata}
        >
          {t("edit.chooseMetadata")}
        </Button>
      </div>

      {error && (
        <p className="dialog-error" role="alert" data-testid="edit-error">
          {error}
        </p>
      )}
      <div className="edit-actions">
        <Button variant="outline" className="edit-btn" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          className="edit-btn edit-primary"
          disabled={saving}
        >
          {t("common.save")}
        </Button>
      </div>
    </form>
  );
}

/** Editar o jogo: nome, comando, preferências, tags, coleções, favorito e oculto. */
export default function EditDialog({
  id,
  onClose,
  onChooseMetadata,
}: {
  id: number;
  onClose: () => void;
  onChooseMetadata: (id: number) => void;
}) {
  const t = useT();
  const game = useGame(id);
  return (
    <DialogFrame title={t("edit.title")} onClose={onClose} wide ready={!!game.data} testId="edit-dialog">
      {game.data ? (
        <EditForm game={game.data} onClose={onClose} onChooseMetadata={() => onChooseMetadata(id)} />
      ) : game.isPending ? (
        <Skeleton height={160} />
      ) : (
        <p className="dialog-error" role="alert">
          {errorText(game.error)}
        </p>
      )}
    </DialogFrame>
  );
}
