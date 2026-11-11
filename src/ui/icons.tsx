import type { ReactNode } from "react";

function Svg({ children, size = 14 }: { children: ReactNode; size?: number }) {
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
export const ProfileIcon = () => (
  <Svg>
    <circle cx="8" cy="5.5" r="2.5" />
    <path d="M3 14c.5-3 2.5-4 5-4s4.5 1 5 4" />
  </Svg>
);
