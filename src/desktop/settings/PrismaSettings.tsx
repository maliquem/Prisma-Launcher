import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { usePrisma } from "../../data/queries";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import Backloggd from "./Backloggd";
import Hltb from "./Hltb";
import Keys from "./Keys";
import Metadata from "./Metadata";
import Stores from "./Stores";
import SourceOrder from "./SourceOrder";
import { Category, Group, Row } from "./layout";

export default function PrismaSettings() {
  const t = useT();
  const toast = useToast();
  const prisma = usePrisma();
  const s = prisma.data;

  let status = "";
  if (s) {
    if (!s.installed) status = t("settings.prismaNotInstalled");
    else if (!s.connected) status = t("settings.prismaDisconnected");
    else
      status = s.appVersion
        ? t("settings.prismaConnected", { version: s.appVersion })
        : t("settings.prismaConnectedNoVersion");
  }

  return (
    <Group title={t("settings.prisma")}>
      {s && (
        <>
          <Row name={t("settings.prismaStatus")}>
            <p className="set-value" data-testid="prisma-status">
              {status}
            </p>
          </Row>
          {s.connected && (
            <Row stack name={t("settings.prismaCaps")}>
              {s.caps.length > 0 ? (
                <ul className="set-caps">
                  {s.caps.map((c) => (
                    <li key={c} className="mono">
                      {c}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="set-hint">{t("settings.prismaNoCaps")}</p>
              )}
            </Row>
          )}
          {!s.installed && (
            <Row name={t("settings.row.prismaLearn")} hint={t("settings.row.prismaLearnHint")}>
              <Button
                variant="outline"
                className="edit-btn"
                onClick={() =>
                  void api
                    .prismaLearnMore()
                    .catch((e) => toast.show(errorText(e), { tone: "error" }))
                }
              >
                {t("status.learnPrisma")}
              </Button>
            </Row>
          )}
        </>
      )}
    </Group>
  );
}

/** Integrações: o Prisma e as chaves de API dos serviços. */
export function Integrations() {
  const t = useT();
  return (
    <Category id="integrations" title={t("settings.integrations")}>
      <PrismaSettings />
      <Stores />
      <SourceOrder />
      <Metadata />
      <Hltb />
      <Backloggd />
      <Keys />
    </Category>
  );
}
