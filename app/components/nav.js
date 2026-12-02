'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function Nav({ items }) {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Modules">
      {items.map((it) => (
        <Link key={it.href} href={it.href} aria-current={(it.href === '/' ? path === '/' : path.startsWith(it.href)) ? 'page' : undefined}>
          {it.label}
        </Link>
      ))}
    </nav>
  );
}
