type LogoProps = {
  className?: string;
};

/** A page with a speech bubble: documents you can talk to. */
export function Logo({ className }: LogoProps) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="8" className="fill-indigo-600" />
      <path d="M10 8h8l5 5v11a1 1 0 0 1-1 1H10a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" className="fill-white" />
      <path d="M18 8v5h5" className="fill-indigo-200" />
      <path d="M12 16h8M12 19.5h5" strokeWidth="1.6" strokeLinecap="round" className="stroke-indigo-600" />
    </svg>
  );
}
