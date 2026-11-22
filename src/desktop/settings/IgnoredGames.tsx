import { useT } from "../../data/i18n";
import { useIgnoredGames, useUnignoreGame } from "../../data/queries";
import Button from "../../ui/Button";
import LoadError from "../../ui/LoadError";
import Skeleton from "../../ui/Skeleton";
import { useErrorToast, useToast } from "../../ui/Toast";
import { Group, Opt, Row } from "./layout";

/** Configurações › Biblioteca › Ignorados: o que a pessoa disse que não é jogo, com "Voltar a mostrar". */
export default function IgnoredGames() {
  const t = useT();
  const toast = useToast();
  const fail = useErrorToast();
  const q = useIgnoredGames();
  const unignore = useUnignoreGame();

  let body;
  if (q.isError) body = <LoadError error={q.error} onRetry={() => void q.refetch()} />;
  else if (!q.data) body = <Skeleton height={48} />;
  else if (q.data.length === 0)
    body = (
      <Opt>
        <p className="set-hint">{t("settings.ignoredEmpty")}</p>
      </Opt>
    );
  else
    body = q.data.map((g) => (
      <Row
        key={`${g.source}:${g.sourceId}`}
        name={g.name}
        hint={[t(`source.${g.source}`), g.path].filter(Boolean).join(" · ")}
        data-testid="ignored-row"
      >
        <Button
          variant="outline"
          className="edit-btn"
          aria-label={t("settings.ignoredShowFor", { name: g.name })}
          aria-disabled={unignore.isPending}
          onClick={() =>
            !unignore.isPending &&
            unignore.mutate(
              { source: g.source, sourceId: g.sourceId, exe: g.path ?? undefined, name: g.name },
              { onSuccess: () => toast.show(t("settings.ignoredShown", { name: g.name })), onError: fail },
            )
          }
        >
          {t("settings.ignoredShow")}
        </Button>
      </Row>
    ));

  return (
    <Group title={t("settings.grp.ignored")}>
      <Opt>
        <p className="set-hint">{t("settings.ignoredHint")}</p>
      </Opt>
      {body}
    </Group>
  );
}
