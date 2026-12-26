import { useId } from 'react';

export interface BrandMarkProps {
  variant?: 'dark' | 'light';
  size?: number;
  className?: string;
}

/**
 * Custom Free Invoice geometric Split-Zero / Notched-Ledger mark.
 * Uses React useId() so multiple marks on the same page never share SVG mask/clip IDs.
 */
export function BrandMark({
  variant = 'dark',
  size = 28,
  className = '',
}: BrandMarkProps) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const maskId = `fi-split-${safeId}`;
  const clipUlId = `fi-ul-${safeId}`;
  const clipLrId = `fi-lr-${safeId}`;

  const upperFill = variant === 'dark' ? '#9FE870' : '#112A1F';
  const lowerFill = variant === 'dark' ? '#FFFFFF' : '#1A6E35';
  const notchFill = variant === 'dark' ? '#9FE870' : '#9FE870';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      <defs>
        <mask id={maskId}>
          <rect width="32" height="32" fill="white" />
          <rect
            x="-4"
            y="14.1"
            width="40"
            height="3.8"
            fill="black"
            transform="rotate(-45 16 16)"
          />
        </mask>
        <clipPath id={clipUlId}>
          <polygon points="0,0 32,0 0,32" />
        </clipPath>
        <clipPath id={clipLrId}>
          <polygon points="32,0 32,32 0,32" />
        </clipPath>
      </defs>
      <g mask={`url(#${maskId})`}>
        <path
          clipPath={`url(#${clipUlId})`}
          fillRule="evenodd"
          clipRule="evenodd"
          d="M16 2.5C9.373 2.5 4 7.873 4 14.5v3C4 24.127 9.373 29.5 16 29.5c6.627 0 12-5.373 12-12v-3c0-6.627-5.373-12-12-12Zm0 6.2c-3.203 0-5.8 2.597-5.8 5.8v3c0 3.203 2.597 5.8 5.8 5.8s5.8-2.597 5.8-5.8v-3c0-3.203-2.597-5.8-5.8-5.8Z"
          fill={upperFill}
        />
        <path
          clipPath={`url(#${clipLrId})`}
          fillRule="evenodd"
          clipRule="evenodd"
          d="M16 2.5C9.373 2.5 4 7.873 4 14.5v3C4 24.127 9.373 29.5 16 29.5c6.627 0 12-5.373 12-12v-3c0-6.627-5.373-12-12-12Zm0 6.2c-3.203 0-5.8 2.597-5.8 5.8v3c0 3.203 2.597 5.8 5.8 5.8s5.8-2.597 5.8-5.8v-3c0-3.203-2.597-5.8-5.8-5.8Z"
          fill={lowerFill}
        />
      </g>
      <rect x="24.2" y="2.8" width="4.4" height="4.4" rx="1" fill={notchFill} />
    </svg>
  );
}
