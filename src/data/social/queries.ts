import { useQuery, useQueryClient } from "@tanstack/react-query";
import { send } from "./noticeBus";
import { useEffect } from "react";
import { keys } from "../keys";
import * as api from "./api";
import type { SocialSettings } from "./types";
import { resetNetOnline, seedNetOnline, setSelf } from "./events";

const k = keys.social;

/** Ligado ou não, meu NodeId e apelido. Também diz ao estado de não lidas quem sou eu. */
export function useSocialStatus() {
  const q = useQuery({ queryKey: k.status, queryFn: api.socialStatus });
  const me = q.data?.nodeId ?? null;
  const enabled = q.data?.enabled;
  const online = q.data?.online;
  useEffect(() => setSelf(me), [me]);
  useEffect(() => {
    if (enabled === false) {
      resetNetOnline();
    } else if (enabled && online !== undefined) {
      seedNetOnline(online);
    }
  }, [enabled, online]);
  return q;
}

export const useFriends = (enabled = true) =>
  useQuery({ queryKey: k.friends, queryFn: api.socialFriends, enabled });
export const usePresence = (enabled = true) =>
  useQuery({ queryKey: k.presence, queryFn: api.socialPresence, enabled });
export const useConversations = (enabled = true) =>
  useQuery({ queryKey: k.conversations, queryFn: api.socialConversations, enabled });
export const useAudioDevices = () =>
  useQuery({ queryKey: k.audio, queryFn: api.socialAudioDevices, staleTime: 60_000 });
export const useSocialSettings = (enabled = true) =>
  useQuery({ queryKey: k.settings, queryFn: api.socialSettingsGet, enabled });

/** O código vale 30 min; pede outro um pouco antes de vencer. */
export const useMyCode = (enabled = true) =>
  useQuery({
    queryKey: [...k.all, "myCode"],
    queryFn: api.socialMyCode,
    enabled,
    staleTime: 25 * 60 * 1000,
    refetchInterval: 25 * 60 * 1000,
  });

/** Grava parte das configurações do social e recarrega o que depende delas. */
export function useSocialSave() {
  const qc = useQueryClient();
  return (s: SocialSettings) =>
    api.socialSettingsSet(s).then(() => {
      // A outra janela (principal ou Amigos) também relê: Ocupado tem que calar os avisos lá.
      send("social-settings-changed");
      return qc.invalidateQueries({ queryKey: k.all });
    });
}
