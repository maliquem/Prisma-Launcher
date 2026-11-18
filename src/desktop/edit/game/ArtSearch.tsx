import { useT } from "../../../data/i18n";
import { useArtSearch } from "../../../data/queries";
import type { ArtCandidate, ArtKind } from "../../../data/types";
import LoadError from "../../../ui/LoadError";
import Skeleton from "../../../ui/Skeleton";

/** Grade de candidatos do SteamGridDB para uma arte. */
export default function ArtSearch({ id, kind, onPick }: { id: number; kind: ArtKind; onPick(c: ArtCandidate): void }) {
  const t = useT();
  const q = useArtSearch(id, kind, true);
  if (q.isPending) return <Skeleton height={96} />;
  if (q.error) return <LoadError error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.length === 0) return <p className="dialog-note">{t("gameEdit.media.noResults")}</p>;
  return (
    <div className="ge-art-grid">
      {q.data.map((c) => (
        <button
          key={c.url}
          type="button"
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
