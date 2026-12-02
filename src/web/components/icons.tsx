import type { ReactNode, SVGProps } from 'react';

const Svg = ({ children, ...p }: SVGProps<SVGSVGElement> & { children: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    {children}
  </svg>
);

export const IconFunnel = () => (
  <Svg><path d="M3 5h18l-7 8v6l-4-2v-4L3 5z" /></Svg>
);
export const IconPair = () => (
  <Svg><path d="M4 18V9M10 18V5M16 18v-6M22 18H2" /></Svg>
);
export const IconWallet = () => (
  <Svg><path d="M3 7a2 2 0 0 1 2-2h13v4M3 7v10a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z" /><circle cx="16.5" cy="13.5" r="1" /></Svg>
);
export const IconLog = () => (
  <Svg><path d="M5 6h14M5 12h14M5 18h9" /></Svg>
);
export const IconGate = () => (
  <Svg><path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" /></Svg>
);
