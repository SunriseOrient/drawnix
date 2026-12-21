import type React from 'react';

const createIcon = (svg: React.ReactElement) => () => svg;

export const FilesIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
    <path d="M1.8 4.2c0-.66.54-1.2 1.2-1.2h3l1.25 1.5h5.75c.66 0 1.2.54 1.2 1.2v6.1c0 .66-.54 1.2-1.2 1.2H3c-.66 0-1.2-.54-1.2-1.2V4.2Z" />
    <path d="M1.8 6.2h12.4" />
  </svg>
);

export const PlusIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
    <path d="M8 3.2v9.6M3.2 8h9.6" strokeLinecap="round" />
  </svg>
);

export const CloseIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
    <path d="m3.6 3.6 8.8 8.8M12.4 3.6l-8.8 8.8" strokeLinecap="round" />
  </svg>
);

export const TrashIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
    <path
      d="M2.8 4.4h10.4M6 4.4V3.2c0-.44.36-.8.8-.8h2.4c.44 0 .8.36.8.8v1.2M4 4.4l.6 8.2c.04.55.5.98 1.05.98h4.7c.55 0 1.01-.43 1.05-.98L12 4.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DuplicateIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
    <rect x="5.4" y="5.4" width="7.4" height="7.4" rx="1.2" />
    <path d="M10.6 5.4V4.2c0-.66-.54-1.2-1.2-1.2H4.2c-.66 0-1.2.54-1.2 1.2v5.2c0 .66.54 1.2 1.2 1.2h1.2" />
  </svg>
);

export const EditIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
    <path d="M10.9 2.8l2.3 2.3-7.3 7.3-2.9.6.6-2.9 7.3-7.3Z" strokeLinejoin="round" />
    <path d="M9.6 4.1l2.3 2.3" />
  </svg>
);

export const BackIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
    <path d="M9.6 3.4 5 8l4.6 4.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const SearchIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
    <circle cx="7.2" cy="7.2" r="4.2" />
    <path d="m10.4 10.4 3 3" strokeLinecap="round" />
  </svg>
);

export const UserIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
    <circle cx="8" cy="5.2" r="2.6" />
    <path d="M2.8 13.4c.7-2.4 2.7-3.7 5.2-3.7s4.5 1.3 5.2 3.7" strokeLinecap="round" />
  </svg>
);

export const SyncIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
    <path d="M13.2 7.2A5.2 5.2 0 0 0 4 4.2L3 5.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M3 2.4v2.8h2.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M2.8 8.8A5.2 5.2 0 0 0 12 11.8l1-1" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M13 13.6v-2.8h-2.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const ChevronDownIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
    <path d="m4 6.2 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const LogoutIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
    <path d="M6.2 2.8H3.8c-.66 0-1.2.54-1.2 1.2v8c0 .66.54 1.2 1.2 1.2h2.4" strokeLinecap="round" />
    <path d="M10.2 11 13.4 8l-3.2-3M13 8H6.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const CloudIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
    <path
      d="M4.6 12.4h6.9a2.7 2.7 0 0 0 .5-5.35A4 4 0 0 0 4.4 6.2a3.1 3.1 0 0 0 .2 6.2Z"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const RestoreIcon = createIcon(
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
    <path d="M3.2 7.6a4.8 4.8 0 1 1 1.3 3.6" strokeLinecap="round" />
    <path d="M3.2 4.2v3.4h3.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
