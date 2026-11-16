import { errorText } from "../../../data/errors";
import { useT } from "../../../data/i18n";
import { useArtSearch } from "../../../data/queries";
import type { ArtCandidate, ArtKind } from "../../../data/types";
import Skeleton from "../../../ui/Skeleton";

/** Grade de candidatos do SteamGridDB para uma arte. */
export default function ArtSearch({ id, kind, onPick }: { id: number; kind: ArtKind; onPick(c: ArtCandidate): void }) {
  const t = useT();
  const q = useArtSearch(id, kind, true);
  if (q.isPending) return <Skeleton height={96} />;
  if (q.error) return <p className="dialog-error" role="alert">{errorText(q.error)}</p>;
  if (q.data.length === 0) return <p className="dialog-note">{t("gameEdit.media.noResults")}</p>;
  return (
    <div className="ge-art-grid" role="list">
      {q.data.map((c) => (
        <button
          key={c.url}
          type="button"
          role="listitem"
          className="ge-art-pick"
          aria-label={t("gameEdit.media.pick", { size: `${c.width}x${c.height}` })}
          onClick={() => onPick(c)}
        >
          <img src={c.thumbUrl} alt="" loading="lazy" />
          <span className="mono">{`${c.width}x${c.height}`}</span>
        </button>
      ))}
    </div>
  );
}
