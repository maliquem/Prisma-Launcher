import * as api from "../../data/api";
import { getActivity, subscribeActivity } from "../../data/activity";

/**
 * Conquistas da boas-vindas: rodam depois do scan das lojas (que o passo Lojas começa), mesmo que a
 * boas-vindas já tenha fechado. Falhas aparecem no rodapé pelos eventos do núcleo.
 */
export function importAchievementsAfterScan(): void {
  const go = () => void api.refreshAchievements(null).catch(() => {});
  if (!getActivity().refreshing) return go();
  const stop = subscribeActivity(() => {
    if (getActivity().refreshing) return;
    stop();
    go();
  });
}
