import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useClearMetadata, useRequeueMissingMetadata } from "../../data/queries";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import { useConfirm } from "../edit/ConfirmDialog";
import { Group, Row } from "./layout";

/**
 * Metadados: apagar o que veio dos provedores (textos e artes baixadas) para buscar tudo de novo,
 * e rebuscar só os jogos que ficaram sem. Jogos, tempo, sessões, notas, edições e a arte
 * escolhida à mão não saem.
 */
export default function Metadata() {
  const t = useT();
  const toast = useToast();
  const [confirm, dialog] = useConfirm();
  const clear = useClearMetadata();
  const retry = useRequeueMissingMetadata();

  const onClear = async () => {
    const ok = await confirm({
      title: t("settings.metaClearTitle"),
      message: t("settings.metaClearBody"),
      confirmLabel: t("settings.metaClearConfirm"),
    });
    if (!ok) return;
    clear.mutate(undefined, {
      onSuccess: (n) => toast.show(t("settings.metaClearDone", { count: n })),
      onError: (e) => toast.show(errorText(e, t), { tone: "error" }),
    });
  };
  const onRetry = () =>
    retry.mutate(undefined, {
      onSuccess: (n) => toast.show(t(n > 0 ? "settings.metaRetryDone" : "settings.metaRetryNone", { count: n })),
      onError: (e) => toast.show(errorText(e, t), { tone: "error" }),
    });

  return (
    <Group title={t("settings.metadata")}>
      <Row name={t("settings.metaRetry")} hint={t("settings.metaRetryHint")}>
        <Button variant="outline" className="edit-btn" disabled={retry.isPending} onClick={onRetry}>
          {t("settings.metaRetry")}
        </Button>
      </Row>
      <Row name={t("settings.metaClear")} hint={t("settings.metaClearHint")}>
        <Button variant="outline" className="edit-btn" disabled={clear.isPending} onClick={() => void onClear()}>
          {t("settings.metaClear")}
        </Button>
      </Row>
      {dialog}
    </Group>
  );
}
