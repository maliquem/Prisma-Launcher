import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { pickSharePaths, socialSend, socialShareFiles, socialTyping } from "../data/social/api";
import Popover from "../ui/Popover";
import { useErrorToast } from "../ui/Toast";
import { FilesIcon, SendIcon } from "./icons";

/** Igual a MAX_TEXT no crate social. */
export const MAX_TEXT = 4000;
/** O sinal de "escrevendo" sai no máximo a cada 3 s. */
const TYPING_EVERY_MS = 3000;

type Props = {
  conv: string;
  placeholder?: string;
  onSend?: (text: string) => void;
};

/** Caixa de mensagem: Enter envia; digitar avisa "escrevendo" a cada 3 s. */
export function Composer({ conv, placeholder, onSend }: Props) {
  const t = useT();
  const qc = useQueryClient();
  const fail = useErrorToast();
  const [text, setText] = useState("");
  const [flying, setFlying] = useState(0);
  const [attachOpen, setAttachOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const attachRef = useRef<HTMLButtonElement>(null);
  const lastTyping = useRef(0);
  const send = useMutation({
    mutationFn: (s: string) => socialSend(conv, s),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.social.messages(conv) }),
  });

  const shareFile = async (directory: boolean) => {
    setAttachOpen(false);
    try {
      const paths = await pickSharePaths(directory);
      if (!paths.length) return;
      setSharing(true);
      await socialShareFiles(conv, paths);
      void qc.invalidateQueries({ queryKey: keys.social.messages(conv) });
    } catch (e) {
      fail(e);
    } finally {
      setSharing(false);
    }
  };

  const submit = () => {
    const s = text.trim();
    if (!s) return;
    setText("");
    setFlying((n) => n + 1);
    lastTyping.current = 0;
    send.mutate(s, { onError: () => setText(s) });
    onSend?.(s);
  };

  const change = (v: string) => {
    setText(v);
    const now = Date.now();
    if (v && now - lastTyping.current >= TYPING_EVERY_MS) {
      lastTyping.current = now;
      void socialTyping(conv).catch(() => {});
    }
  };

  return (
    <form
      className="comp"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="sfield">
        <button
          ref={attachRef}
          type="button"
          className="attach"
          disabled={sharing}
          aria-label={t("social.file.shareBtn")}
          title={t("social.file.shareBtn")}
          aria-haspopup="menu"
          aria-expanded={attachOpen}
          onClick={() => setAttachOpen((v) => !v)}
        >
          <FilesIcon />
        </button>
        <Popover open={attachOpen} onClose={() => setAttachOpen(false)} anchorRef={attachRef} placement="top-start">
          <div className="cmenu" role="menu" aria-label={t("social.file.shareBtn")}>
            <button type="button" role="menuitem" className="cmenu-item" onClick={() => void shareFile(false)}>
              <FilesIcon />
              {t("social.file.pickFile")}
            </button>
            <button type="button" role="menuitem" className="cmenu-item" onClick={() => void shareFile(true)}>
              <FilesIcon />
              {t("social.file.pickFolder")}
            </button>
          </div>
        </Popover>
        <input
          autoFocus
          value={text}
          maxLength={MAX_TEXT}
          placeholder={placeholder ?? t("social.composer.placeholder")}
          aria-label={t("social.composer.label")}
          onChange={(e) => change(e.target.value)}
        />
        <button
          type="submit"
          className="send"
          key={flying}
          data-go={flying > 0 || undefined}
          disabled={!text.trim()}
          aria-label={t("social.composer.send")}
        >
          <SendIcon />
        </button>
      </div>
      {send.isError && (
        <div className="cerr" role="alert">
          {t("social.composer.failed")}
        </div>
      )}
    </form>
  );
}
