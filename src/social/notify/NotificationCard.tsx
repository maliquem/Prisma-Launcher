import { useT } from "../../data/i18n";
import type { Notice, NoticeActionPayload } from "../../data/social/types";
import { Avatar } from "../Avatar";
import { GameArt } from "../GameArt";

/** Um aviso: miniatura do jogo (convite e "começou a jogar") ou fotinha, rótulo, título, linha e ações opcionais. */
export function NotificationCard({
  notice,
  onClick,
  onAction,
  art,
}: {
  notice: Notice;
  onClick: () => void;
  onAction?: (payload: NoticeActionPayload) => void;
  /** Arte do jogo pelo nome; sem ela (janela de avisos, sem consultas) a miniatura é o degradê. */
  art?: (game: string) => string | null;
}) {
  const t = useT();
  const game = (notice.kind === "invite" || notice.kind === "playing" || notice.kind === "streamRequest") && notice.body ? notice.body : null;
  const hasActions = !!notice.actions?.length;

  const content = (
    <>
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
    </>
  );

  if (!hasActions) {
    return (
      <button type="button" className="ntf" role="status" data-kind={notice.kind} onClick={onClick}>
        {content}
      </button>
    );
  }

  return (
    <div className="ntf ntf-has-acts" role="status" data-kind={notice.kind}>
      <button type="button" className="ntf-main" onClick={onClick}>
        {content}
      </button>
      <div className="ntf-acts">
        {notice.actions!.map((act, i) => (
          <button
            key={i}
            type="button"
            className={`ntf-act${act.primary ? " pri" : ""}${act.danger ? " dg" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onAction?.(act.payload);
            }}
          >
            {act.label}
          </button>
        ))}
      </div>
    </div>
  );
}
