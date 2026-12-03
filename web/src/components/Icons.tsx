const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

export const SunIcon = () => (
  <svg {...base}>
    <path d="M4 18h16M7 14a5 5 0 0 1 10 0M12 4v3M5.6 7.6l2 2M18.4 7.6l-2 2" />
  </svg>
);
export const ListIcon = () => (
  <svg {...base}>
    <path d="M6 4h12v16l-6-4-6 4z" />
  </svg>
);
export const SlidersIcon = () => (
  <svg {...base}>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </svg>
);
export const BookmarkIcon = () => (
  <svg {...base}>
    <path d="M6 4h12v16l-6-4-6 4z" />
  </svg>
);
export const SparkIcon = () => (
  <svg {...base}>
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
  </svg>
);
export const GoogleIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.8z" />
    <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
    <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8z" />
    <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
  </svg>
);
export const CheckIcon = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12.5l2.5 2.5L16 9.5" />
  </svg>
);
export const FlameIcon = () => (
  <svg {...base}>
    <path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2-4.6.3 1.6 1.2 2.6 2.2 2.6C11 8.6 11 6 12 3z" />
  </svg>
);
export const ThumbUpIcon = () => (
  <svg {...base}>
    <path d="M7 10v10H4V10h3Z" />
    <path d="M7 10l4-7c1.4 0 2.3 1.2 2 2.6L12.4 9H18a2 2 0 0 1 2 2.3l-1.2 6.9A2 2 0 0 1 16.8 20H7" />
  </svg>
);
export const ThumbDownIcon = () => (
  <svg {...base}>
    <path d="M7 14V4H4v10h3Z" />
    <path d="M7 14l4 7c1.4 0 2.3-1.2 2-2.6L12.4 15H18a2 2 0 0 0 2-2.3l-1.2-6.9A2 2 0 0 0 16.8 4H7" />
  </svg>
);
