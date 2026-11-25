import { useRef, type CSSProperties } from "react";
import { openExternal } from "../../data/api";
import type { GameDetail, GameEdit } from "../../data/types";
import { useDataRows } from "../../desktop/game/DataBlock";
import { SiteIcon } from "../../ui/siteIcons";
import { linkName, siteOf } from "../../ui/siteOf";
import { useFocus, useFocusAction } from "../focus/Focus";

/** Placa de um link: o direcional passa de uma em uma e A abre o site. */
function Plate({ i, url, name }: { i: number; url: string; name: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const site = siteOf(url);
  useFocusAction(ref, (a) => {
    if (a !== "confirm") return false;
    void openExternal(url);
    return true;
  });
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={-1}
      className="tv-site"
      style={{ "--brand": site.color } as CSSProperties}
      aria-label={name}
      data-f
      data-site={i}
    >
      <SiteIcon site={site} />
    </button>
  );
}

/** Corpo do bloco Dados na TV: fileira de placas (sem links, some) e o resto de Dados só para ler (pastas não abrem o Explorer). */
export function GameData({ game, edit }: { game: GameDetail; edit?: GameEdit }) {
  const focused = useFocus().focused;
  const rows = useDataRows(game, edit, true);
  const links = edit?.links ?? [];
  const at = focused?.closest(".tv-sites") ? Number(focused.dataset.site) : -1;
  const cur = links[at];
  return (
    <>
      {links.length > 0 && (
        <>
          <div className="tv-strip tv-sites" data-sx data-pad="96">
            {links.map((l, i) => (
              <Plate key={`${i}-${l.url}`} i={i} url={l.url} name={linkName(l)} />
            ))}
          </div>
          <div className="tv-site-name">
            {cur && (
              <>
                {linkName(cur)}
                {linkName(cur) !== siteOf(cur.url).host && <span>{siteOf(cur.url).host}</span>}
              </>
            )}
          </div>
        </>
      )}
      <div className="tv-panel tv-data">
        {rows.map((r) => (
          <div key={r.key} className={r.wide ? "tv-drow wide" : "tv-drow"}>
            {r.label}
            <b>{r.value}</b>
          </div>
        ))}
      </div>
    </>
  );
}
