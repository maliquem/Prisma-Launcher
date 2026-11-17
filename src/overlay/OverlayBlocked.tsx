import { useT } from "../data/i18n";
import { useOverlayBlocked } from "../data/overlay";
import { useToast } from "../ui/Toast";

/** Na janela principal: o overlay não abriu porque o jogo estava em tela cheia exclusiva. */
export function OverlayBlocked() {
  const t = useT();
  const toast = useToast();
  useOverlayBlocked(() => toast.show(t("overlay.blocked")));
  return null;
}
