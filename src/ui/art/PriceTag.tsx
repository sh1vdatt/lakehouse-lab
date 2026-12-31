/** Every fix costs something else. */
export function PriceTag() {
  return (
    <svg className="art price-tag" viewBox="0 0 44 44" aria-hidden="true">
      <path className="ink thin" d="M13 14q-9 -3 -10 -11" />
      <path d="M9 18L18 9H34q4 0 4 4V29L27 40z" fill="var(--active-peach)" transform="translate(1.6 1.3)" />
      <path className="ink" d="M9 18L18 9H34q4 0 4 4V29L27 40z" />
      <path d="M13.500 16a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0 -5 0z" fill="var(--paper)" />
      <path className="ink thin" d="M13.500 16a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0 -5 0zM23 19l8 8M20 23l6 6" />
    </svg>
  );
}
