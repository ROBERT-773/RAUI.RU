import type { ReactNode } from 'react';

const shapes: Record<string, ReactNode> = {
  collapse: <path d="m14 6-6 6 6 6" />,
  expand: <path d="m10 6 6 6-6 6" />,
  list: (
    <>
      <path d="M9 6h12M9 12h12M9 18h12" />
      <path d="M3 6h1M3 12h1M3 18h1" />
    </>
  ),
  area: (
    <>
      <path d="m4 8 8-5 8 6-3 10-12-2Z" strokeDasharray="3 2" />
      <circle cx="4" cy="8" r="1.5" />
      <circle cx="17" cy="19" r="1.5" />
    </>
  ),
  ruler: (
    <>
      <path d="m3 15 12-12 6 6L9 21Z" />
      <path d="m9 10 3 3m1-7 3 3m-11 5 3 3" />
    </>
  ),
  pin: (
    <>
      <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" />
      <circle cx="12" cy="10" r="2.3" />
    </>
  ),
  compare: (
    <>
      <path d="M12 3v17m-5 1h10M3 7l9-2 9 2M5 7 2 14h6L5 7Zm14 0-3 7h6l-3-7Z" />
    </>
  ),
  flag: (
    <>
      <path d="M5 21V4m0 1c5-4 9 4 15 0v9c-6 4-10-4-15 0" />
    </>
  ),
  pencil: (
    <>
      <path d="m4 16 12-12a2.1 2.1 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4" />
    </>
  ),
  heart: (
    <path d="M20.5 4.8a5.1 5.1 0 0 0-7.3 0L12 6.1l-1.2-1.3a5.1 5.1 0 0 0-7.3 7.1L12 20l8.5-8.1a5 5 0 0 0 0-7.1Z" />
  ),
  share: (
    <>
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="5" r="2.5" />
      <circle cx="18" cy="19" r="2.5" />
      <path d="m8.2 10.7 7.6-4.4m-7.6 7 7.6 4.4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  layers: (
    <>
      <path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5" />
    </>
  ),
  locate: <path d="m20 4-6 16-3-7-7-3Z" />,
};

export default function MapIcon({ name }: { name: keyof typeof shapes }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {shapes[name]}
    </svg>
  );
}
