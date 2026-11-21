import { useEffect, useRef, useState } from "react";
import { openMediaFolder, pickImage, removeArt, setArtFile, setArtUrl, setOverride } from "../../../../data/api";
import { assetUrl } from "../../../../data/assets";
import { useT } from "../../../../data/i18n";
import { useArtChange, useArtInfo } from "../../../../data/queries";
import type { ArtKind, MediaEdit } from "../../../../data/types";
import Button from "../../../../ui/Button";
import ArtSearch from "../ArtSearch";

/** Resolução esperada de cada arte (requisitos, Mídia). */
export const EXPECTED: Record<ArtKind, [number, number]> = {
  icon: [512, 512],
  cover: [600, 900],
  background: [1920, 620],
  logo: [640, 360],
  banner: [460, 215],
};

function ArtCard({ id, kind, media, onError, search }: { id: number; kind: ArtKind; media: MediaEdit; onError(e: unknown): void; search?: boolean }) {
  const t = useT();
  const art = media.art[kind];
  const info = useArtInfo(art?.path ?? null);
  const change = useArtChange();
  const [url, setUrl] = useState<string | null>(null);
  const [searching, setSearching] = useState(!!search);
  const ref = useRef<HTMLElement>(null);
  // Veio do "Trocar arte" do menu: rola até a arte escolhida.
  useEffect(() => {
    if (search) ref.current?.scrollIntoView({ block: "nearest" });
  }, [search]);
  const [ew, eh] = EXPECTED[kind]!;
  const label = t(`gameEdit.media.${kind}`);
  const run = (fn: () => Promise<unknown>) => change.mutate({ id, run: async () => void (await fn()) }, { onError });
  const low = info.data ? info.data[0] < ew || info.data[1] < eh : false;
  const changed = media.user.includes(kind) || media.hidden.includes(kind);

  return (
    <section ref={ref} className="ge-art" aria-label={label} data-kind={kind}>
      <div className="ge-label">
        <span className="mono">{label}</span>
        {changed && (
          <button
            type="button"
            className="edit-link mono"
            aria-label={t("gameEdit.resetField", { field: label })}
            onClick={() =>
              run(() => (media.user.includes(kind) ? removeArt(id, kind) : setOverride(id, `art.hidden.${kind}`, null)))
            }
          >
            {t("gameEdit.reset")}
          </button>
        )}
      </div>
      <div className="ge-art-preview">
        {art ? <img src={assetUrl(art.thumbPath ?? art.path)} alt="" /> : <span className="dialog-note">{t("gameEdit.media.none")}</span>}
      </div>
      <p className="mono ge-res">
        {info.data && (
          <span className={low ? "ge-res-low" : undefined} data-low={low || undefined}>
            {`${info.data[0]}x${info.data[1]}`}
          </span>
        )}{" "}
        <span className="dialog-note">{t("gameEdit.media.expected", { size: `${ew}x${eh}` })}</span>
      </p>
      <div className="edit-inline ge-art-actions">
        <Button variant="outline" className="edit-btn" disabled={change.isPending} onClick={() => pickImage().then((p) => p && run(() => setArtFile(id, kind, p)), onError)}>
          {t("gameEdit.media.file")}
        </Button>
        <Button variant="outline" className="edit-btn" aria-expanded={url !== null} onClick={() => setUrl(url === null ? "" : null)}>
          {t("gameEdit.media.url")}
        </Button>
        <Button variant="outline" className="edit-btn" aria-expanded={searching} onClick={() => setSearching((s) => !s)}>
          {t("gameEdit.media.search")}
        </Button>
        <Button variant="outline" className="edit-btn" disabled={!art || change.isPending} onClick={() => run(() => removeArt(id, kind))}>
          {t("gameEdit.media.remove")}
        </Button>
      </div>
      {url !== null && (
        <div className="edit-inline">
          <input
            aria-label={t("gameEdit.media.urlLabel", { field: label })}
            placeholder="https://"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Button
            className="edit-btn"
            disabled={!/^https?:\/\/\S+$/i.test(url.trim()) || change.isPending}
            onClick={() => {
              run(() => setArtUrl(id, kind, url.trim()));
              setUrl(null);
            }}
          >
            {t("gameEdit.media.apply")}
          </Button>
        </div>
      )}
      {searching && (
        <ArtSearch
          id={id}
          kind={kind}
          onPick={(c) => {
            run(() => setArtUrl(id, kind, c.url));
            setSearching(false);
          }}
        />
      )}
    </section>
  );
}

/** Ícone, capa e fundo. A arte é aplicada na hora, sem esperar o Salvar. */
export default function Media({ id, media, onError, search }: { id: number; media: MediaEdit; onError(e: unknown): void; search?: ArtKind }) {
  const t = useT();
  return (
    <div className="ge-media">
      <div className="ge-media-top">
        <p className="dialog-note">{t("gameEdit.media.immediate")}</p>
        <Button variant="outline" className="edit-btn" onClick={() => openMediaFolder(id).catch(onError)}>
          {t("gameEdit.media.openFolder")}
        </Button>
      </div>
      <div className="ge-art-row">
        {(Object.keys(EXPECTED) as ArtKind[]).map((k) => (
          <ArtCard key={k} id={id} kind={k} media={media} onError={onError} search={k === search} />
        ))}
      </div>
    </div>
  );
}
