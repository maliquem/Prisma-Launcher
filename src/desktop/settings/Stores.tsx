import { Fragment } from "react";
import { errorText } from "../../data/errors";
import { useActivity } from "../../data/activity";
import { formatRelativeDay } from "../../data/format";
import { useT } from "../../data/i18n";
import {
  useRefreshStores,
  useSetSetting,
  useSetting,
  useStoreLogin,
  useStoreLogout,
  useStoreStatus,
} from "../../data/queries";
import type { SourceId, StoreStatus } from "../../data/types";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import Choice from "./Choice";
import { Group, Row } from "./layout";

const NAME: Partial<Record<SourceId, string>> = { steam: "Steam", epic: "Epic Games", gog: "GOG" };

/** Chave por loja em `Settings` ("installed" ou "all"), a mesma que o núcleo lê (`stores::SCOPE_PREFIX`). */
const scopeKey = (store: SourceId) => `stores.scope.${store}`;

/** "Todos os jogos da conta" (padrão) ou "só os instalados". Voltar para "todos" busca os comprados de novo. */
function ScopeChoice({ store, name, connected }: { store: SourceId; name: string; connected: boolean }) {
  const t = useT();
  const toast = useToast();
  const scope = useSetting(scopeKey(store), "all").value === "installed" ? "installed" : "all";
  const set = useSetSetting();
  const refresh = useRefreshStores();
  const change = (v: "all" | "installed") =>
    set.mutate(
      { key: scopeKey(store), value: v },
      {
        onSuccess: () => v === "all" && connected && refresh.mutate(),
        onError: (e) => toast.show(errorText(e), { tone: "error" }),
      },
    );
  return (
    <Choice
      sub
      label={t("settings.storeScope", { name })}
      value={scope}
      options={[
        { value: "all", label: t("settings.storeScopeAll") },
        { value: "installed", label: t("settings.storeScopeInstalled") },
      ]}
      onChange={change}
    />
  );
}

/**
 * Lojas: os jogos comprados e não instalados entram na biblioteca depois do login em cada uma, e cada loja
 * escolhe se traz todos os jogos da conta ou só os instalados. `bare`: sem o título, para a Boas-vindas.
 */
export default function Stores({ bare }: { bare?: boolean }) {
  const t = useT();
  const toast = useToast();
  const status = useStoreStatus().data ?? [];
  const login = useStoreLogin();
  const logout = useStoreLogout();
  const refresh = useRefreshStores();
  const { storesRefreshing, storeFailures } = useActivity();
  const lastRun = Number(useSetting("stores.last_run", "").value) || 0;
  const anyConnected = status.some((s) => s.connected);

  const enter = (s: StoreStatus) =>
    login.mutate(s.store, { onError: (e) => toast.show(errorText(e), { tone: "error" }) });

  return (
    <Group title={t("settings.stores")} bare={bare}>
      <p className="set-hint">{t("settings.storesIntro")}</p>
      <p className="set-hint">{t("settings.storesScopeHint")}</p>
      {status.map((s) => {
        const failure = storeFailures[s.store];
        const name = NAME[s.store] ?? s.store;
        const state = s.connected
          ? s.account
            ? t("settings.storeConnectedAs", { name: s.account })
            : t("settings.storeConnected")
          : t("settings.storeNotConnected");
        return (
          <Fragment key={s.store}>
            <Row
              name={name}
              hint={
                <>
                  {state}
                  {!s.login && !s.connected && ` · ${t("settings.storeSteamHint")}`}
                  {failure && (
                    <span className="err-text" role="alert">
                      {" · "}
                      {errorText({ code: failure, params: {} })}
                    </span>
                  )}
                </>
              }
            >
              {s.login &&
                (s.connected ? (
                  <Button variant="outline" className="edit-btn" onClick={() => logout.mutate(s.store)}>
                    {t("settings.storeLogout")}
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    className="edit-btn"
                    disabled={login.isPending}
                    onClick={() => enter(s)}
                  >
                    {t("settings.storeLogin")}
                  </Button>
                ))}
            </Row>
            <ScopeChoice store={s.store} name={name} connected={s.connected} />
          </Fragment>
        );
      })}
      {!bare && (
        <Row
          name={t("settings.storesRefresh")}
          hint={
            lastRun > 0
              ? t("settings.storesLastRun", { when: formatRelativeDay(lastRun, Math.floor(Date.now() / 1000)) })
              : t("settings.storesNever")
          }
        >
          <Button
            variant="outline"
            className="edit-btn"
            disabled={!anyConnected || storesRefreshing}
            aria-busy={storesRefreshing}
            title={anyConnected ? undefined : t("settings.storesRefreshNone")}
            onClick={() => refresh.mutate()}
          >
            {storesRefreshing ? t("settings.storesRefreshing") : t("settings.storesRefreshNow")}
          </Button>
        </Row>
      )}
    </Group>
  );
}
