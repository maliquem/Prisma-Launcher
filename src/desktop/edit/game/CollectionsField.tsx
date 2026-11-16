import { useState } from "react";
import { useT } from "../../../data/i18n";
import {
  useCollections,
  useCreateCollection,
  useDeleteCollection,
  useRenameCollection,
} from "../../../data/queries";
import Button from "../../../ui/Button";

/**
 * Coleções: marcar entra no rascunho (vale no Salvar). Criar, renomear e apagar mexem na coleção
 * em si, então valem na hora.
 */
export default function CollectionsField({
  value,
  onChange,
  onError,
}: {
  value: number[];
  onChange(v: number[]): void;
  onError(e: unknown): void;
}) {
  const t = useT();
  const cols = useCollections();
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
      onSuccess: (id) => {
        setFresh("");
        onChange([...value, id]);
      },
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
    rename.mutate({ id: renaming.id, name }, { onSuccess: () => setRenaming(null), onError });
  }

  return (
    <fieldset className="edit-field">
      <legend className="mono">{t("edit.collections")}</legend>
      {(cols.data ?? []).length === 0 && <p className="dialog-note mono">{t("edit.collectionsEmpty")}</p>}
      <ul className="edit-collections">
        {(cols.data ?? []).map((c) => {
          const member = value.includes(c.id);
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
                    onChange={() => onChange(member ? value.filter((x) => x !== c.id) : [...value, c.id])}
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
                      onChange(value.filter((x) => x !== c.id));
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
