import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { socialSend, socialTyping } from "../data/social/api";
import { SendIcon } from "./icons";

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
  const [text, setText] = useState("");
  const [flying, setFlying] = useState(0);
  const lastTyping = useRef(0);
  const send = useMutation({
    mutationFn: (s: string) => socialSend(conv, s),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.social.messages(conv) }),
  });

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
