import { useT } from "../../data/i18n";
import type { Notice } from "../../data/social/types";
import { Avatar } from "../Avatar";
import { GameArt } from "../GameArt";

/** Um aviso: miniatura do jogo (convite e "começou a jogar") ou fotinha, rótulo, título e uma linha. */
export function NotificationCard({
  notice,
  onClick,
  art,
}: {
  notice: Notice;
  onClick: () => void;
  /** Arte do jogo pelo nome; sem ela (janela de avisos, sem consultas) a miniatura é o degradê. */
  art?: (game: string) => string | null;
}) {
  const t = useT();
  const game = (notice.kind === "invite" || notice.kind === "playing") && notice.body ? notice.body : null;
  return (
    <button type="button" className="ntf" role="status" data-kind={notice.kind} onClick={onClick}>
      {game ? (
        <GameArt game={game} url={art?.(game) ?? null} className="th" />
      ) : (
        <Avatar decorative id={notice.avatarOf} name={notice.avatarName} size={36} />
      )}
      <span className="ntf-tx tx">
        <span className="lbl">{t(`social.notice.lbl.${notice.kind}`)}</span>
        <b>{notice.title}</b>
        {notice.body && <small>{notice.body}</small>}
      </span>
    </button>
  );
}
