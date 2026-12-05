import type { ReactNode } from "react";

/** Ícones do mockup do social (traço de 24 px). */
function I({ children }: { children: ReactNode }) {
  return (
    <svg className="si" viewBox="0 0 24 24" aria-hidden>
      {children}
    </svg>
  );
}

export const SendIcon = () => <I><path d="M5 12h13M13 6l6 6-6 6" /></I>;
export const CheckIcon = () => <I><path className="d" d="M5 12.5l4.5 4.5L19 7.5" /></I>;
export const ChecksIcon = () => (
  <I><path className="d" d="M2 12.5l4.5 4.5L16 7.5M10 16l1 1 9.5-9.5" /></I>
);
export const ClockIcon = () => (
  <I>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </I>
);
export const PlusIcon = () => <I><path d="M12 5v14M5 12h14" /></I>;
export const PadIcon = () => (
  <I>
    <path d="M7 8h10a4 4 0 0 1 4 4.5l-.6 4A2.5 2.5 0 0 1 16 17.5L14.5 15h-5L8 17.5a2.5 2.5 0 0 1-4.4-1l-.6-4A4 4 0 0 1 7 8z" />
    <path d="M8 11v3M6.5 12.5h3" />
  </I>
);
export const MicIcon = () => (
  <I>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </I>
);
export const MicOffIcon = () => (
  <I>
    <path d="M15 10V6a3 3 0 0 0-5.7-1.3M9 9v2a3 3 0 0 0 4.6 2.5M5 11a7 7 0 0 0 11.3 5.5M19 11a7 7 0 0 1-.6 2.8M12 18v3M3 3l18 18" />
  </I>
);
export const HeadIcon = () => (
  <I>
    <path d="M4 15v-3a8 8 0 0 1 16 0v3" />
    <rect x="3" y="14" width="4" height="6" rx="1.5" />
    <rect x="17" y="14" width="4" height="6" rx="1.5" />
  </I>
);
export const LeaveIcon = () => <I><path d="M4 14c3-3 13-3 16 0l-2 3-3-1v-2c-2-.6-4-.6-6 0v2l-3 1z" /></I>;
export const UserPlusIcon = () => (
  <I>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M19 8v6M16 11h6" />
  </I>
);
export const UserMinusIcon = () => (
  <I>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 11h6" />
  </I>
);
export const UsersIcon = () => (
  <I>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M15.5 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c1.8.7 3 2.4 3.5 5.2" />
  </I>
);
export const HeadOffIcon = () => (
  <I>
    <path d="M4 15v-3a8 8 0 0 1 13.3-6M20 12v3" />
    <rect x="3.5" y="14" width="4" height="6" rx="1.5" />
    <rect x="16.5" y="14" width="4" height="6" rx="1.5" />
    <path d="M3 3l18 18" />
  </I>
);
export const ChevIcon = () => <I><path d="m9 6 6 6-6 6" /></I>;
export const CopyIcon = () => (
  <I>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
  </I>
);
export const PencilIcon = () => (
  <I>
    <path d="M4 20h4L19 9l-4-4L4 16Z" />
    <path d="m13.5 6.5 4 4" />
  </I>
);
export const MsgIcon = () => <I><path d="M4 5h16v11H9l-5 4Z" /></I>;
export const BlockIcon = () => (
  <I>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m6 6 12 12" />
  </I>
);
export const DoorIcon = () => <I><path d="M14 4H6v16h8M10 12h11M18 9l3 3-3 3" /></I>;
export const AlertIcon = () => (
  <I>
    <path d="M12 3.5 21.5 20h-19Z" />
    <path d="M12 10v4.5M12 17.5h.01" />
  </I>
);
export const FilesIcon = () => (
  <I>
    <path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5Z" />
    <path d="M12 10v5M9.5 12.5 12 15l2.5-2.5" />
  </I>
);
export const ArrowLeftIcon = () => <I><path d="M19 12H6M11 6l-6 6 6 6" /></I>;

/** As três barrinhas de "Em voz". */
export const Eq = () => (
  <span className="eq" aria-hidden>
    <i />
    <i />
    <i />
  </span>
);
