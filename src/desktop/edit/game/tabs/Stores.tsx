import { useState } from "react";
import { useT } from "../../../../data/i18n";
import { useGame, useGames, useJoinGames, useSeparateGame, useSetDefaultStore, useSetStoreOff } from "../../../../data/queries";
import Button from "../../../../ui/Button";
import Segmented from "../../../../ui/Segmented";
import { storeNames, storesOf } from "../../../grid/storeChoice";
import { normalize } from "../../../library";
import Field from "../Field";

/** Quantos jogos a busca de "Juntar com" mostra. */
const JOIN_RESULTS = 6;

/**
 * As lojas da entrada (vale na hora): desligar uma, escolher a padrão do Jogar, separar uma loja
 * ou juntar outro jogo. Nada se perde: cada loja guarda o próprio tempo, sessões e edições.
 */
export default function Stores({ id, onError }: { id: number; onError(e: unknown): void }) {
  const t = useT();
  const game = useGame(id).data;
  const all = useGames().data ?? [];
  const setOff = useSetStoreOff();
  const setDefault = useSetDefaultStore();
  const separate = useSeparateGame();
  const join = useJoinGames();
  const [query, setQuery] = useState("");
  if (!game) return null;

  const stores = storesOf(game);
  const on = stores.filter((s) => !s.off);
  const many = stores.length > 1;
  const q = normalize(query.trim());
  const found = q
    ? all.filter((g) => g.id !== id && normalize(g.name).includes(q)).slice(0, JOIN_RESULTS)
    : [];
  const name = (source: string) => t(`source.${source}`);

  return (
    <div className="ge-grid">
      <div className="ge-field ge-wide">
        <span className="ge-label mono">{t("gameEdit.stores.list")}</span>
        <ul className="ge-stores">
          {stores.map((s) => {
            // A última loja ligada não desliga: o Jogar ficaria sem onde abrir.
            const last = !s.off && on.length === 1;
            return (
              <li key={s.id}>
                <label className="edit-check" data-disabled={last || undefined}>
                  <input
                    type="checkbox"
                    checked={!s.off}
                    disabled={last}
                    onChange={(e) => setOff.mutate({ id: s.id, off: !e.target.checked }, { onError })}
                  />
                  <span>{name(s.source)}</span>
                </label>
                <span className="label" data-tone="dim">
                  {t(s.installed ? "gameEdit.stores.installed" : "gameEdit.stores.notInstalled")}
                </span>
                {many && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={separate.isPending}
                    onClick={() => separate.mutate(s.id, { onError })}
                  >
                    {t("gameEdit.stores.separate", { store: name(s.source) })}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {many && on.length === 1 && <p className="dialog-note">{t("gameEdit.stores.lastOn")}</p>}
      </div>
      {many && (
        <div className="ge-field ge-wide">
          <Segmented
            label={t("gameEdit.stores.default")}
            value={String(on.some((s) => s.id === game.storeDefault) ? game.storeDefault : "ask")}
            options={[
              { value: "ask", label: t("gameEdit.stores.ask") },
              ...on.map((s) => ({ value: String(s.id), label: name(s.source) })),
            ]}
            onChange={(v) =>
              setDefault.mutate({ entry: id, store: v === "ask" ? null : Number(v) }, { onError })
            }
          />
          <p className="dialog-note">{t("gameEdit.stores.defaultHint")}</p>
        </div>
      )}
      <Field label={t("gameEdit.stores.join")} htmlFor="ge-join" hint={t("gameEdit.stores.joinHint")} wide>
        <input
          id="ge-join"
          type="search"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {q && (
          <ul className="ge-join-results" aria-live="polite">
            {found.length === 0 && <li className="dialog-note">{t("gameEdit.stores.joinNone")}</li>}
            {found.map((g) => (
              <li key={g.id}>
                <span className="ge-join-name" title={g.name}>
                  {g.name}
                </span>
                <span className="label" data-tone="dim">
                  {storeNames(g, t)}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={join.isPending}
                  onClick={() => join.mutate({ into: id, other: g.id }, { onError, onSuccess: () => setQuery("") })}
                >
                  {t("gameEdit.stores.joinButton")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Field>
      <p className="dialog-note ge-wide">{t("gameEdit.stores.instant")}</p>
    </div>
  );
}
