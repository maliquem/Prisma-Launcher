import type { ReactNode } from "react";
import { BACK, RAINBOW, SLICES } from "./gem";

function Svg({ children, size = 14 }: { children: ReactNode; size?: number | string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

export const StarIcon = ({ filled = false }: { filled?: boolean }) => (
  <Svg>
    <path
      d="M8 1.8l1.9 4 4.3.5-3.2 3 .9 4.3L8 11.4l-3.9 2.2.9-4.3-3.2-3 4.3-.5z"
      fill={filled ? "currentColor" : "none"}
    />
  </Svg>
);
export const PencilIcon = () => (
  <Svg>
    <path d="M2.5 13.5l.7-3L10.8 3l2.2 2.2-7.6 7.6z" />
    <path d="M9.5 4.3l2.2 2.2" />
  </Svg>
);
export const MeterIcon = () => (
  <Svg>
    <path d="M2 12a6 6 0 1112 0" />
    <path d="M8 12l3-4" />
  </Svg>
);
/** Tela com metade acesa: HDR. */
export const HdrIcon = () => (
  <Svg>
    <rect x="2" y="3" width="12" height="10" rx="1.5" />
    <path d="M8 3h4.5A1.5 1.5 0 0114 4.5v7a1.5 1.5 0 01-1.5 1.5H8z" fill="currentColor" />
  </Svg>
);
export const ShareIcon = () => (
  <Svg>
    <circle cx="4" cy="8" r="1.6" />
    <circle cx="12" cy="4" r="1.6" />
    <circle cx="12" cy="12" r="1.6" />
    <path d="M5.4 7.2l5.2-2.4M5.4 8.8l5.2 2.4" />
  </Svg>
);
export const ReplayIcon = () => (
  <Svg>
    <path d="M3 8a5 5 0 105-5H5" />
    <path d="M7 1L5 3l2 2" />
  </Svg>
);
export const PadIcon = () => (
  <Svg>
    <path d="M4.5 4.5h7a3 3 0 012.9 3.6l-.6 3a1.8 1.8 0 01-3.1.8L9.6 10.5H6.4l-1.1 1.4a1.8 1.8 0 01-3.1-.8l-.6-3A3 3 0 014.5 4.5z" />
    <path d="M5 7v2M4 8h2" />
  </Svg>
);
export const SoundIcon = () => (
  <Svg>
    <path d="M2.5 6h2.5l3.5-3v10L5 10H2.5z" />
    <path d="M11 5.5a3.5 3.5 0 010 5M12.8 3.8a6 6 0 010 8.4" />
  </Svg>
);
export const FullscreenIcon = () => (
  <Svg>
    <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
  </Svg>
);
/** Engrenagem de oito dentes: configurações. */
export const GearIcon = ({ size = 14 }: { size?: number | string }) => (
  <Svg size={size}>
    <path d="M6.79 3.15L6.97 1.48h2.06l.18 1.67 1.37.56 1.3-1.05 1.46 1.46-1.05 1.3.56 1.37 1.67.18v2.06l-1.67.18-.56 1.37 1.05 1.3-1.46 1.46-1.3-1.05-1.37.56-.18 1.67H6.97l-.18-1.67-1.37-.56-1.3 1.05-1.46-1.46 1.05-1.3-.56-1.37-1.67-.18V6.97l1.67-.18.56-1.37-1.05-1.3 1.46-1.46 1.3 1.05z" />
    <circle cx="8" cy="8" r="2" />
  </Svg>
);
export const BoltIcon = () => (
  <Svg>
    <path d="M9 1.5L3.5 9H8l-1 5.5L12.5 7H8z" />
  </Svg>
);
export const ChevronIcon = () => (
  <Svg size={10}>
    <path d="M4 6l4 4 4-4" />
  </Svg>
);

export const ChevronRightIcon = ({ size = 14 }: { size?: number | string }) => (
  <Svg size={size}>
    <path d="M6 3.5L10.5 8 6 12.5" />
  </Svg>
);
export const ChevronLeftIcon = ({ size = 14 }: { size?: number | string }) => (
  <Svg size={size}>
    <path d="M10 3.5L5.5 8l4.5 4.5" />
  </Svg>
);
export const ChevronUpIcon = () => (
  <Svg>
    <path d="M3.5 10L8 5.5l4.5 4.5" />
  </Svg>
);
export const ChevronDownIcon = () => (
  <Svg>
    <path d="M3.5 6L8 10.5 12.5 6" />
  </Svg>
);
export const ArrowLeftIcon = () => (
  <Svg size={12}>
    <path d="M13 8H3M7 4L3 8l4 4" />
  </Svg>
);
export const PlayIcon = () => (
  <Svg size={12}>
    <path d="M5 3.5v9l7-4.5z" fill="currentColor" />
  </Svg>
);
export const DownloadIcon = () => (
  <Svg size={12}>
    <path d="M8 2.5v8M4.5 7.5L8 11l3.5-3.5M3 13.5h10" strokeWidth={1.6} />
  </Svg>
);
export const FilesIcon = () => (
  <Svg>
    <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0 1 14 6v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12Z" />
    <path d="M8 7v3.5M6.2 8.8 8 10.6l1.8-1.8" />
  </Svg>
);
export const PauseIcon = () => (
  <Svg size={12}>
    <path d="M5 3.5v9M11 3.5v9" strokeWidth={2} />
  </Svg>
);
export const CloseIcon = () => (
  <Svg size={12}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </Svg>
);
/** Botões da janela (barra de título própria). */
export const MinimizeIcon = () => (
  <Svg size={12}>
    <path d="M3.5 8h9" />
  </Svg>
);
export const MaximizeIcon = () => (
  <Svg size={12}>
    <rect x="3.5" y="3.5" width="9" height="9" rx="1" />
  </Svg>
);
export const RestoreIcon = () => (
  <Svg size={12}>
    <rect x="3.5" y="5.5" width="7" height="7" rx="1" />
    <path d="M5.5 5.5v-2h7v7h-2" />
  </Svg>
);
export const CheckIcon = () => (
  <Svg>
    <path d="M3 8.5l3.2 3L13 4.5" />
  </Svg>
);
/** Mais opções: três pontos. */
export const MoreIcon = () => (
  <Svg>
    <path d="M3.5 8h.01M8 8h.01M12.5 8h.01" strokeWidth="2.4" />
  </Svg>
);
export const MinusIcon = () => (
  <Svg>
    <path d="M3 8h10" />
  </Svg>
);
/** Abre fora do Launcher (outro app ou o navegador). */
export const ExternalIcon = () => (
  <Svg>
    <path d="M9.5 2.5h4v4M13.5 2.5L7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" />
  </Svg>
);
export const PlusIcon = ({ size = 14 }: { size?: number | string }) => (
  <Svg size={size}>
    <path d="M8 3v10M3 8h10" />
  </Svg>
);
/** Erro: triângulo com exclamação (o aviso não depende só da cor). */
export const BugIcon = () => (
  <Svg>
    <ellipse cx="8" cy="9.2" rx="3.2" ry="4.2" />
    <path d="M6 3.6a2 2 0 014 0M8 5.4v7.8M4.8 8H2.5M11.2 8h2.3M5 11l-2 1.3M11 11l2 1.3M5.2 6.2L3.4 5M10.8 6.2L12.6 5" />
  </Svg>
);
export const CoffeeIcon = () => (
  <Svg>
    <path d="M2.5 6h8v4a3 3 0 01-3 3h-2a3 3 0 01-3-3zM10.5 7h1.2a1.8 1.8 0 010 3.6h-1.2M5 2.5v1.5M8 2.5v1.5" />
  </Svg>
);
export const AlertIcon = () => (
  <Svg>
    <path d="M8 2.2L14.5 13.5h-13z" />
    <path d="M8 6.5v3M8 11.6v.1" />
  </Svg>
);
export const InfoIcon = () => (
  <Svg>
    <circle cx="8" cy="8" r="6" />
    <path d="M8 7.5v3.5M8 5v.1" />
  </Svg>
);
export const ReloadIcon = () => (
  <Svg>
    <path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3" />
  </Svg>
);
export const ArrowRightIcon = () => (
  <Svg>
    <path d="M2.5 8h11M9.5 4l4 4-4 4" />
  </Svg>
);

/* Menu de botão direito do jogo (Plano 19 item 19). */
export const StoreIcon = () => (
  <Svg>
    <path d="M2.7 6h10.6l-.7 7.3H3.4zM5.3 6V4.7a2.7 2.7 0 0 1 5.4 0V6" />
  </Svg>
);
export const PrismaIcon = () => (
  <Svg>
    <path d="M8 2 2 13.3h12zM8 2v11.3" />
  </Svg>
);
export const LinkIcon = () => (
  <Svg>
    <path d="M6.7 9.3a2.7 2.7 0 0 0 3.8 0l2-2a2.7 2.7 0 0 0-3.8-3.8l-.7.7M9.3 6.7a2.7 2.7 0 0 0-3.8 0l-2 2a2.7 2.7 0 0 0 3.8 3.8l.7-.7" />
  </Svg>
);
export const CopyIcon = () => (
  <Svg>
    <rect x="5.3" y="5.3" width="8" height="8" rx="1.3" />
    <path d="M10.7 5.3v-2a.7.7 0 0 0-.7-.7H3.3a.7.7 0 0 0-.7.7V10a.7.7 0 0 0 .7.7h2" />
  </Svg>
);
export const FolderIcon = () => (
  <Svg>
    <path d="M2 4.7a1.3 1.3 0 0 1 1.3-1.3H6l1.3 1.3h5.4A1.3 1.3 0 0 1 14 6v5.3a1.3 1.3 0 0 1-1.3 1.3H3.3A1.3 1.3 0 0 1 2 11.3z" />
  </Svg>
);
export const ShortcutIcon = () => (
  <Svg>
    <path d="M9.3 2.7h4v4M13.3 2.7l-6 6M12 9.3v3.4a.7.7 0 0 1-.7.7H3.3a.7.7 0 0 1-.7-.7V4.7a.7.7 0 0 1 .7-.7h3.4" />
  </Svg>
);
export const DiskIcon = () => (
  <Svg>
    <ellipse cx="8" cy="4" rx="5.3" ry="2" />
    <path d="M2.7 4v8c0 1.1 2.4 2 5.3 2s5.3-.9 5.3-2V4M2.7 8c0 1.1 2.4 2 5.3 2s5.3-.9 5.3-2" />
  </Svg>
);
export const EyeOffIcon = () => (
  <Svg>
    <path d="M2 2l12 12M7.1 4.1A6.6 6.6 0 0 1 8 4c3.3 0 6 4 6 4a10.7 10.7 0 0 1-1.7 2.1M4.4 4.4C2.9 5.4 2 8 2 8s2.7 4 6 4a5.7 5.7 0 0 0 2.9-.8M6.6 6.6a2 2 0 0 0 2.8 2.8" />
  </Svg>
);
/** "Não é jogo · Ignorar": círculo cortado. */
export const BanIcon = () => (
  <Svg>
    <circle cx="8" cy="8" r="5.7" />
    <path d="M4 4l8 8" />
  </Svg>
);
export const ListIcon = () => (

  <Svg>
    <path d="M2.7 4h10.6M2.7 8h10.6M2.7 12h6.6" />
  </Svg>
);
export const FlagIcon = () => (
  <Svg>
    <path d="M3.3 14V2.7h7.4L9.3 5.3l1.4 2.7H3.3" />
  </Svg>
);
export const ImageIcon = () => (
  <Svg>
    <rect x="2" y="2.7" width="12" height="10.6" rx="1.3" />
    <circle cx="6" cy="6.7" r="1.3" />
    <path d="M14 10.7l-3.3-3.4-6 6" />
  </Svg>
);
export const UninstallIcon = () => (
  <Svg>
    <path d="M2.7 5.3h10.6v7.4a.7.7 0 0 1-.7.7H3.3a.7.7 0 0 1-.7-.7zM2 2.7h12v2.6H2zM6 9.3h4" />
  </Svg>
);
export const TrashIcon = () => (
  <Svg>
    <path d="M2.7 4.7h10.6M6 4.7v-2h4v2M4 4.7l.7 8.6h6.6l.7-8.6" />
  </Svg>
);

/** Gema do Prisma Launcher (hexágono facetado em 6 fatias, seguindo a paleta do tema). */
export const PrismaMark = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" className="prisma-mark" aria-hidden>
    <path d={BACK} style={{ fill: `var(--gem-back, ${RAINBOW[4]})` }} />
    {SLICES.map((d, i) => (
      <path key={i} d={d} style={{ fill: `var(--gem-${i}, ${RAINBOW[i]})` }} />
    ))}
  </svg>
);
export const CloudUpIcon = () => (
  <Svg>
    <path d="M4.5 11.5h-.5a3 3 0 0 1-.3-6 4 4 0 0 1 7.6-1A3 3 0 0 1 12 11.5h-.5M8 13.5v-6M5.8 9.5 8 7.3l2.2 2.2" />
  </Svg>
);
export const PinIcon = ({ filled = false }: { filled?: boolean }) => (
  <Svg>
    <path d="M6 2.5h4l-.5 4 2.5 2.5H4l2.5-2.5z" fill={filled ? "currentColor" : "none"} />
    <path d="M8 9v4.5" />
  </Svg>
);
export const PcIcon = () => (
  <Svg>
    <rect x="2" y="3" width="12" height="8" rx="1" />
    <path d="M6 14h4M8 11v3" />
  </Svg>
);
export const ShiftIcon = () => (
  <Svg>
    <path d="M8 2.5L2.5 8.5H6v5h4v-5h3.5z" />
  </Svg>
);
