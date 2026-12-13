/**
 * The mark of the app: a glass ball for looking ahead, a euro sign because it is about money, and
 * the open lotus it rests in for peace of mind. The ball takes the colours of the chosen theme.
 * The same drawing, in the colours the app came with, is public/favicon.svg.
 */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="mark" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id="mark-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--mark1)' }} />
          <stop offset=".55" style={{ stopColor: 'var(--mark2)' }} />
          <stop offset="1" style={{ stopColor: 'var(--mark3)' }} />
        </linearGradient>
        <radialGradient id="mark-s" cx=".32" cy=".26" r=".6">
          <stop offset="0" stopColor="#fff" stopOpacity=".55" />
          <stop offset=".55" stopColor="#fff" stopOpacity=".08" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d="M31 60C20 60 11 55 7 45c10-1 20 4 24 15Z" fill="#7be0b8" />
      <path d="M33 60c11 0 20-5 24-15-10-1-20 4-24 15Z" fill="#7be0b8" />
      <circle cx="32" cy="26" r="22" fill="url(#mark-g)" />
      <circle cx="32" cy="26" r="22" fill="url(#mark-s)" />
      <path
        d="M15.5 21a17.5 17.5 0 0 1 9-11"
        fill="none"
        stroke="#fff"
        strokeOpacity=".7"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <g fill="none" stroke="#fff" strokeWidth="4.4" strokeLinecap="round">
        <path d="M39.8 18.8a9.6 9.6 0 1 0 0 14.4" />
        <path d="M20.5 23.4h12.2M20.5 28.6h10.4" />
      </g>
      <path d="M32 62c-6-3-7-9-0-15 7 6 6 12 0 15Z" fill="#22c58b" />
    </svg>
  );
}
