import { useQuery } from "@tanstack/react-query";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { useClearMetadata, useRequeueMissingMetadata, useSetting } from "../../data/queries";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import { useConfirm } from "../edit/ConfirmDialog";
import Choice from "./Choice";
import { Check, Group, Row } from "./layout";
import { useSave } from "./useSave";

/** Igual a `AUTO_METADATA_KEY` do núcleo: desligado, o jogo novo vai direto para a Análise manual. */
export const AUTO_METADATA_KEY = "metadata.auto";
/** Igual a `SCOPE_KEY` do núcleo: "installed" deixa os comprados fora da fila até a página abrir. */
export const METADATA_SCOPE_KEY = "metadata.scope";
const SCOPES = ["all", "installed"] as const;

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
  const save = useSave();
  const auto = useSetting(AUTO_METADATA_KEY, "true").value !== "false";
  const scope = useSetting(METADATA_SCOPE_KEY, "all").value === "installed" ? "installed" : "all";
  const counts = useQuery({ queryKey: keys.metadataScope, queryFn: api.metadataScopeCounts }).data;

  const onClear = async () => {
    if (clear.isPending) return;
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
    !retry.isPending &&
    retry.mutate(undefined, {
      onSuccess: (n) => toast.show(t(n > 0 ? "settings.metaRetryDone" : "settings.metaRetryNone", { count: n })),
      onError: (e) => toast.show(errorText(e, t), { tone: "error" }),
    });

  return (
    <Group title={t("settings.metadata")}>
      <Check
        label={t("settings.metaAuto")}
        hint={t("settings.metaAutoHint")}
        checked={auto}
        onChange={(v) => save(AUTO_METADATA_KEY, v ? "true" : "false", auto ? "true" : "false")}
      />
      <Choice
        sub
        label={t("settings.metaScope")}
        value={scope}
        options={SCOPES.map((v) => ({
          value: v,
          label: counts ? t(`settings.metaScope.${v}Count`, { count: counts[v] }) : t(`settings.metaScope.${v}`),
        }))}
        onChange={(v) => save(METADATA_SCOPE_KEY, v, scope)}
        hint={t("settings.metaScopeHint")}
      />

      <Row name={t("settings.metaRetry")} hint={t("settings.metaRetryHint")}>
        <Button variant="outline" className="edit-btn" aria-disabled={retry.isPending} onClick={onRetry}>
          {retry.isPending ? t("settings.metaRetrying") : t("settings.metaRetry")}
        </Button>
      </Row>
      <Row name={t("settings.metaClear")} hint={t("settings.metaClearHint")}>
        <Button variant="outline" className="edit-btn" aria-disabled={clear.isPending} onClick={() => void onClear()}>
          {clear.isPending ? t("settings.metaClearing") : t("settings.metaClear")}
        </Button>
      </Row>
      {dialog}
    </Group>
  );
}
