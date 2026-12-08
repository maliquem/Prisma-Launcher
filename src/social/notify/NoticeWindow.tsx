import { useCallback, useEffect } from "react";
import { socialNoticeAction, socialNoticeOpen, socialNotices } from "../../data/social/api";
import { onNotice } from "../../data/social/noticeBus";
import { pushNotice } from "../../data/social/notices";
import { NotificationCenter } from "./NotificationCenter";


/** Raiz da janela "avisos": fundo transparente, recebe os avisos do Rust e se esconde quando esvazia. */
export function NoticeWindow() {
  useEffect(() => {
    document.documentElement.classList.add("notice-window");
    return onNotice(pushNotice);
  }, []);
  const hide = useCallback(() => void socialNotices(false).catch(() => {}), []);
  return (
    <NotificationCenter
      placement="window"
      onOpen={(t) => void socialNoticeOpen(t).catch(() => {})}
      onAction={(payload) => void socialNoticeAction(payload).catch(() => {})}
      onEmpty={hide}
    />
  );
}
