import { socialDownloadFile, socialOpenInvite, socialReplyStreamRequest } from "../../data/social/api";
import type { NoticeActionPayload } from "../../data/social/types";

/** Executa a ação inline de um cartão de notificação (Baixar, Assistir/Jogar, Aceitar/Recusar). */
export async function executeNoticeAction(payload: NoticeActionPayload): Promise<void> {
  switch (payload.type) {
    case "downloadFile": {
      const f = payload.file;
      await socialDownloadFile(f.hostId, f.filesId || null, f.addrs ?? [], f.shareId, null);
      break;
    }
    case "openInvite":
      await socialOpenInvite(payload.link);
      break;
    case "replyStreamRequest":
      await socialReplyStreamRequest(payload.nodeId, payload.reqId, payload.accepted, payload.mode);
      break;
  }
}
