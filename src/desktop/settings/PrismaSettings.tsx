import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { usePrisma } from "../../data/queries";
import { CornerButton } from "../../ui/Corners";
import { useToast } from "../../ui/Toast";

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
    <section className="set-section" aria-labelledby="set-prisma">
      <h2 id="set-prisma" className="set-title mono">
        {t("settings.prisma")}
      </h2>
      {s && (
        <>
          <div className="set-field">
            <span className="set-label mono">{t("settings.prismaStatus")}</span>
            <p className="set-value" data-testid="prisma-status">
              {status}
            </p>
          </div>
          {s.connected && (
            <div className="set-field">
              <span className="set-label mono">{t("settings.prismaCaps")}</span>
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
            </div>
          )}
          {!s.installed && (
            <div className="set-row">
              <CornerButton
                className="edit-btn edit-primary mono"
                onClick={() =>
                  void api
                    .prismaLearnMore()
                    .catch((e) => toast.show(errorText(e), { tone: "error" }))
                }
              >
                {t("status.learnPrisma")}
              </CornerButton>
            </div>
          )}
        </>
      )}
    </section>
  );
}
