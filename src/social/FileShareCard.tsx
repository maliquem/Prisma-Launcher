import { useState } from "react";
import { formatBytes } from "../data/format";
import { useT } from "../data/i18n";
import { socialDownloadFile } from "../data/social/api";
import type { Message } from "../data/social/types";
import Button from "../ui/Button";
import { useErrorToast } from "../ui/Toast";
import { CheckIcon, FilesIcon } from "./icons";

type Props = {
  msg: Message;
  from: string;
  mine?: boolean;
  prismaInstalled: boolean;
};

/** Cartão de arquivo ou pasta compartilhado via Prisma P2P com botão direto para baixar. */
export function FileShareCard({ msg, from, mine = false, prismaInstalled }: Props) {
  const t = useT();
  const fail = useErrorToast();
  const [downloading, setDownloading] = useState(false);
  if (msg.kind.type !== "fileShare") return null;
  const f = msg.kind.file;

  const download = () => {
    setDownloading(true);
    socialDownloadFile(f.hostId, f.filesId || null, f.addrs ?? [], f.shareId, null)
      .then(() => {
        setTimeout(() => setDownloading(false), 4000);
      })
      .catch((e) => {
        setDownloading(false);
        fail(e);
      });
  };

  return (
    <div className="inv file-card">
      <div className="file-ic" aria-hidden>
        <FilesIcon />
      </div>
      <div className="inv-b">
        <span className="lbl">
          {t(f.exclusive ? "social.file.eyebrowExclusive" : "social.file.eyebrow")}
        </span>
        <b className="inv-g">{f.name}</b>
        <p>
          {f.isDir
            ? t("social.file.dirMeta", { count: f.fileCount, size: formatBytes(f.bytes) })
            : formatBytes(f.bytes)}
          {!mine && ` · ${from}`}
        </p>
        {mine ? null : !prismaInstalled ? (
          <small className="inv-ft">{t("social.invite.noPrisma")}</small>
        ) : (
          <div className="inv-act">
            {downloading ? (
              <span className="ok-line">
                <CheckIcon />
                {t("social.file.downloading")}
              </span>
            ) : (
              <Button size="sm" variant="outline" onClick={download}>
                <FilesIcon />
                {t("social.file.download")}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
