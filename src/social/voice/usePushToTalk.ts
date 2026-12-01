import { useEffect } from "react";
import { socialPttTyping } from "../../data/social/api";
import { useSocialSettings } from "../../data/social/queries";
import { useVoiceCall } from "../../data/social/voice";

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * Aperte para falar global (lido no Rust sem depender de foco e sem engolir a tecla do jogo).
 * Aqui só informamos ao backend quando o usuário está digitando em algum campo do launcher.
 */
export function usePushToTalk(key: string | null | undefined): void {
  const conv = useVoiceCall()?.conv ?? null;
  useEffect(() => {
    if (!conv || !key) return;
    const sync = () =>
      void socialPttTyping(document.hasFocus() && typing(document.activeElement)).catch(() => {});
    const deferred = () => queueMicrotask(sync);
    const off = () => void socialPttTyping(false).catch(() => {});
    sync();
    window.addEventListener("focusin", sync);
    window.addEventListener("focusout", deferred);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("focusin", sync);
      window.removeEventListener("focusout", deferred);
      window.removeEventListener("blur", off);
      off();
    };
  }, [conv, key]);
}

/** Monta o aperte-para-falar com a tecla das configurações (só busca as configurações durante a chamada). */
export function PushToTalk(): null {
  const inCall = !!useVoiceCall();
  usePushToTalk(useSocialSettings(inCall).data?.pttKey);
  return null;
}
