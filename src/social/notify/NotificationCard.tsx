import type { Notice } from "../../data/social/types";
import { Avatar } from "../Avatar";

/** Um aviso: fotinha, título e uma linha. Clicar abre o destino. */
export function NotificationCard({ notice, onClick }: { notice: Notice; onClick: () => void }) {
  return (
    <button type="button" className="ntf" role="status" data-kind={notice.kind} onClick={onClick}>
      <Avatar id={notice.avatarOf} name={notice.avatarName} size={36} />
      <span className="ntf-tx">
        <b>{notice.title}</b>
        {notice.body && <small>{notice.body}</small>}
      </span>
    </button>
  );
}
