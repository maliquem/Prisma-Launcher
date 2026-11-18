import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { socialEnable } from "../data/social/api";
import Button from "../ui/Button";

/** Primeira vez: explica o que é, pede o apelido e liga o social. */
export function FirstRun() {
  const t = useT();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const enable = useMutation({
    mutationFn: (n: string) => socialEnable(n),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.social.all }),
  });

  return (
    <form
      className="first-run"
      onSubmit={(e) => {
        e.preventDefault();
        const n = name.trim();
        if (n) enable.mutate(n);
      }}
    >
      <span className="ey">{t("social.first.eyebrow")}</span>
      <h2>{t("social.first.title")}</h2>
      <p>{t("social.first.lead")}</p>
      <label className="addf-in">
        <span className="ey">{t("social.first.nameLabel")}</span>
        <input
          value={name}
          maxLength={32}
          autoFocus
          aria-label={t("social.first.nameLabel")}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <p className="hint">{t("social.first.relay")}</p>
      <Button type="submit" disabled={!name.trim() || enable.isPending}>
        {t("social.first.enable")}
      </Button>
      {enable.isError && (
        <p className="err-line" role="alert">
          {errorText(enable.error, t)}
        </p>
      )}
    </form>
  );
}
