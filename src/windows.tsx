import type { ReactElement } from "react";
import App from "./App";

/** Janela de avisos do social (canto da tela). Preenchida na Task 15. */
export function NoticeWindow() {
  return null;
}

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
