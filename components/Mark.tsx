// Brand mark: ledger and statement tiles whose overlap is the match (docs/DESIGN.md).
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#2F2A8A" />
      <rect x="6" y="9" width="12" height="14" rx="3.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" />
      <rect x="14" y="9" width="12" height="14" rx="3.5" fill="none" stroke="#3DDC9F" strokeWidth="2.2" />
      <path d="M14 13h4M14 16h4M14 19h4" stroke="#3DDC9F" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
