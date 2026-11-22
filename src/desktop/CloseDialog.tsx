import { useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { useCloseChoice } from "../data/window";
import Button from "../ui/Button";
import DialogFrame from "./edit/DialogFrame";

/**
 * Pergunta do X (fora de uma sessão de jogo, com `window.on_close = ask`): fechar o launcher ou
 * ir para a bandeja, com a opção de lembrar a escolha.
 */
export default function CloseDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const choice = useCloseChoice();
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function pick(c: "quit" | "tray") {
    setError(null);
    choice.mutate(
      { choice: c, remember },
      {
        // Sair encerra o app; se a casca escondeu a janela (jogo aberto no meio-tempo), o diálogo
        // não deve estar lá quando ela voltar.
        onSuccess: onClose,
        onError: (e) => setError(errorText(e)),
      },
    );
  }

  return (
    <DialogFrame title={t("close.title")} onClose={onClose} testId="close-dialog">
      <div className="edit-form">
      <p className="dialog-note">{t("close.text")}</p>
      <label className="edit-check">
        <input
          type="checkbox"
          checked={remember}
          onChange={(e) => setRemember(e.target.checked)}
        />
        <span>{t("close.remember")}</span>
      </label>
      {remember && <p className="dialog-note">{t("close.rememberHint")}</p>}
      {error && (
        <p className="dialog-error" role="alert">
          {error}
        </p>
      )}
      <div className="edit-actions">
        <Button
          variant="outline"
          className="edit-btn"
          disabled={choice.isPending}
          onClick={() => pick("quit")}
        >
          {t("close.quit")}
        </Button>
        <Button
          className="edit-btn edit-primary"
          data-autofocus
          disabled={choice.isPending}
          onClick={() => pick("tray")}
        >
          {t("close.tray")}
        </Button>
      </div>
      </div>
    </DialogFrame>
  );
}
