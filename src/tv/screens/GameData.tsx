import { useState, type CSSProperties } from "react";
import type { GameDetail, GameEdit } from "../../data/types";
import { usePcgw } from "../../data/queries";
import { useDataRows } from "../../desktop/game/DataBlock";
import { SiteIcon } from "../../ui/siteIcons";
import { gameLinks, linkName, siteOf } from "../../ui/siteOf";
import { useFocus } from "../focus/Focus";
import { TvBrowser } from "../overlays/Browser";
import { Press } from "../ui/Press";

/** Corpo do bloco Dados na TV: fileira de placas (sem links, some) e o resto de Dados só para ler (pastas não abrem o Explorer). */
export function GameData({ game, edit }: { game: GameDetail; edit?: GameEdit }) {
  const focused = useFocus().focused;
  const rows = useDataRows(game, edit, true);
  const links = gameLinks(game.name, edit?.links ?? [], usePcgw(game.id).data?.data?.links);
  const at = focused?.closest(".tv-sites") ? Number(focused.dataset.site) : -1;
  const cur = links[at];
  // O navegador do controle: o do Windows não se usa sem mouse.
  const [browsing, setBrowsing] = useState<string | null>(null);
  return (
    <>
      {browsing && <TvBrowser url={browsing} onClose={() => setBrowsing(null)} />}
      {links.length > 0 && (
        <>
          <div className="tv-strip tv-sites" data-sx data-pad="96">
            {links.map((l, i) => {
              const site = siteOf(l.url);
              return (
                <Press
                  key={`${i}-${l.url}`}
                  className="tv-site"
                  style={{ "--brand": site.color } as CSSProperties}
                  aria-label={linkName(l)}
                  data-site={String(i)}
                  onPress={() => setBrowsing(l.url)}
                >
                  <SiteIcon site={site} />
                </Press>
              );
            })}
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
