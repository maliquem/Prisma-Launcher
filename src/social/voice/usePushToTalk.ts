import { useEffect, useRef } from "react";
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
  const on = useRef(false);
  useEffect(() => {
    if (!conv || !key) {
      // Tirou o aperte-para-falar no meio da chamada: o microfone volta a ficar aberto.
      if (conv && on.current) void setVoiceMuted(false).catch(() => {});
      on.current = false;
      return;
    }
    on.current = true;
    void setVoiceMuted(true).catch(() => {});
    const down = (e: KeyboardEvent) => {
      if (e.code !== key || e.repeat || typing(e.target)) return;
      void setVoiceMuted(false).catch(() => {});
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === key) void setVoiceMuted(true).catch(() => {});
    };
    // Saiu da janela com a tecla apertada (Alt+Tab para o jogo): o keyup não chega aqui, então fecha já.
    const off = () => void setVoiceMuted(true).catch(() => {});
    const hidden = () => document.hidden && off();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", off);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", off);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [conv, key]);
}

/** Monta o aperte-para-falar com a tecla das configurações (só busca as configurações durante a chamada). */
export function PushToTalk() {
  const inCall = !!useVoiceCall();
  usePushToTalk(useSocialSettings(inCall).data?.pttKey);
  return null;
}
