import { assetUrl } from "../../data/assets";
import { useT } from "../../data/i18n";
import { useEmulatorIcon, useEmulators } from "../../data/queries";
import type { Emulator, EmulatorProfile } from "../../data/types";

/** O ícone do exe do emulador; sem ícone (exe ausente ou sem imagem), as iniciais do nome. */
export function EmuLogo({
  emu,
  size = 32,
}: {
  emu: Pick<Emulator, "name" | "exe">;
  size?: number;
}) {
  const icon = useEmulatorIcon(emu.exe).data;
  const initials =
    emu.name
      .replace(/[^A-Za-z0-9 ]/g, "")
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join("")
      .slice(0, 2) || "?";
  return (
    <span
      className="emu-logo"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {icon ? (
        <img src={assetUrl(icon)} alt="" />
      ) : (
        <span className="mono">{initials.toUpperCase()}</span>
      )}
    </span>
  );
}

/** "RetroArch · Snes9x (SNES)" ou só o perfil, quando o emulador tem um perfil só. */
export function profileLabel(e: Emulator, p: EmulatorProfile): string {
  return e.profiles.length > 1 ? `${e.name} · ${p.name}` : p.name;
}

/** Os perfis cadastrados (ativos, ou o já escolhido), com "padrão da plataforma" no topo. */
export function ProfileSelect({
  label,
  value,
  onChange,
  platform,
  className,
}: {
  label: string;
  value: number | null;
  onChange(v: number | null): void;
  /** Só os perfis que aceitam esta plataforma. */
  platform?: string | null;
  className?: string;
}) {
  const t = useT();
  const emus = useEmulators().data ?? [];
  const serves = (p: EmulatorProfile) =>
    !platform ||
    p.platforms.some((x) => x.toLowerCase() === platform.toLowerCase());
  return (
    <select
      className={className}
      aria-label={label}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">{t("emu.profileDefault")}</option>
      {emus.flatMap((e) =>
        e.profiles
          .filter(
            (p) =>
              p.id !== null && ((p.enabled && serves(p)) || p.id === value),
          )
          .map((p) => (
            <option key={p.id} value={p.id ?? ""}>
              {profileLabel(e, p)}
            </option>
          )),
      )}
    </select>
  );
}
