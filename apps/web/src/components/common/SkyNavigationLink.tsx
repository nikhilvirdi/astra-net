import React from 'react';
import { Link } from 'react-router-dom';

export function SkyNavigationLink({
  to,
  children,
  className = '',
}: {
  to: string;
  children: string;
  className?: string;
}): React.ReactElement {
  return (
    <Link
      to={to}
      className={`type-title text-sky-100 hover:text-brass-300 transition-colors flex items-center gap-2 group ${className}`.trimEnd()}
    >
      {children}
      <span className="type-mono group-hover:translate-x-1 transition-transform">→</span>
    </Link>
  );
}
