import type { ReactElement } from "react";
import App from "./App";
import { NoticeWindow } from "./social/notify/NoticeWindow";

export { NoticeWindow };


/** Bolinhas de quem está na voz. Preenchida no Plano 10B. */
export function VoiceHud() {
  return null;
}

/** O que montar em cada janela, pelo rótulo do Tauri. */
export function pickRoot(label: string): ReactElement {
  switch (label) {
    case "avisos":
      return <NoticeWindow />;
    case "hud-voz":
      return <VoiceHud />;
    default:
      return <App />;
  }
}
