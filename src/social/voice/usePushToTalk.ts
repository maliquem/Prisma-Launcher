import { useEffect } from "react";
import { useSocialSettings } from "../../data/social/queries";
import { setVoiceMuted, useVoiceCall } from "../../data/social/voice";

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * Aperte para falar: com uma tecla escolhida (`KeyboardEvent.code`), a chamada começa muda e só abre o
 * microfone enquanto a tecla está apertada. shortcut: só com a janela do launcher em foco; a tecla global
 * vem com o overlay do Plano 11.
 */
export function usePushToTalk(key: string | null | undefined): void {
  const conv = useVoiceCall()?.conv ?? null;
  useEffect(() => {
    if (!conv || !key) return;
    void setVoiceMuted(true).catch(() => {});
    const down = (e: KeyboardEvent) => {
      if (e.code !== key || e.repeat || typing(e.target)) return;
      void setVoiceMuted(false).catch(() => {});
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === key) void setVoiceMuted(true).catch(() => {});
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [conv, key]);
}

/** Monta o aperte-para-falar com a tecla das configurações (só busca as configurações durante a chamada). */
export function PushToTalk() {
  const inCall = !!useVoiceCall();
  usePushToTalk(useSocialSettings(inCall).data?.pttKey);
  return null;
}
