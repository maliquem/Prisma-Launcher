import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { useFriends, useSocialStatus } from "../../data/social/queries";
import { useSocial } from "../../data/social/useSocial";
import { VoiceHud } from "./VoiceHud";

const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });

function Inner() {
  useSocial();
  const me = useSocialStatus().data;
  const friends = useFriends(!!me?.enabled).data ?? [];
  const names: Record<string, string> = Object.fromEntries(friends.map((f) => [f.nodeId, f.name]));
  if (me?.nodeId) names[me.nodeId] = me.name;
  return <VoiceHud names={names} />;
}

/** Raiz da janela "hud-voz": fundo transparente; o roster chega pelo evento (a cada 2 s, no máximo). */
export function VoiceHudWindow() {
  useEffect(() => document.documentElement.classList.add("hud-window"), []);
  return (
    <QueryClientProvider client={client}>
      <Inner />
    </QueryClientProvider>
  );
}
