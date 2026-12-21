export function Mark({ small = false }: { small?: boolean }) {
  return (
    <svg className={small ? 'mark sm' : 'mark'} viewBox="0 0 56 56" fill="none" aria-hidden>
      <path d="M28 4c-10.5 0-19 8.2-19 18.4C9 36 28 52 28 52s19-16 19-29.6C47 12.2 38.5 4 28 4Z" fill="currentColor" opacity=".14" />
      <path d="M28 4c-10.5 0-19 8.2-19 18.4C9 36 28 52 28 52s19-16 19-29.6C47 12.2 38.5 4 28 4Z" stroke="currentColor" strokeWidth="3" />
      <path d="M19 27.5v-3.2l2.6-5.4a2 2 0 0 1 1.8-1.1h9.2a2 2 0 0 1 1.8 1.1l2.6 5.4v3.2a1.5 1.5 0 0 1-1.5 1.5H20.5a1.5 1.5 0 0 1-1.5-1.5Z" fill="currentColor" />
      <circle cx="22.8" cy="29.5" r="2.3" fill="currentColor" />
      <circle cx="33.2" cy="29.5" r="2.3" fill="currentColor" />
      <path d="M22.6 23.6h10.8l-1.7-3.6h-7.4l-1.7 3.6Z" fill="#fff" />
    </svg>
  );
}
