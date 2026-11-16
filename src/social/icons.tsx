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
