/** The logo: a lake house, and what is under the surface. */
export function Mark() {
  return (
    <svg className="art mark" viewBox="0 0 40 40" aria-hidden="true">
      <path d="M10 24V14L20 6l10 8v10z" fill="var(--active)" transform="translate(1 .8)" />
      <path className="ink" d="M10 24V14L20 6l10 8v10" />
      <path d="M16.500 15h7v6h-7z" fill="var(--glow)" />
      <path className="ink" d="M16.500 15h7v6h-7z" />
      <path d="M10 27v5l10 6 10-6v-5z" fill="var(--wave)" opacity=".55" />
      <path className="ink" d="M4 25q4 -3 8 0t8 0t8 0t8 0" />
    </svg>
  );
}
