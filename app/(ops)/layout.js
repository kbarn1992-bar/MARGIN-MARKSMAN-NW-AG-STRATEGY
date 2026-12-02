import Link from 'next/link';
import Nav from '../components/nav.js';
import Footer from '../components/footer.js';
import { config } from '../../lib/runtime.js';
import { requireOperator } from '../../lib/session.js';
import { signOut } from './actions.js';

export const dynamic = 'force-dynamic';

export default async function OpsLayout({ children }) {
  const user = await requireOperator();
  const cfg = config();
  const items = [{ href: '/', label: 'Overview' }];
  if (cfg.modules.procurement) items.push({ href: '/procurement', label: 'Procurement' });
  if (cfg.modules.irrigation) items.push({ href: '/irrigation', label: 'Irrigation' });
  if (cfg.modules.map) items.push({ href: '/map', label: 'Farm map' });
  if (cfg.modules.potatoStorage) items.push({ href: '/potato', label: 'Potato storage' });
  if (user.role === 'admin') items.push({ href: '/users', label: 'Users' }, { href: '/setup', label: 'Setup' });
  return (
    <>
      <header className="top">
        <div className="top-in">
          <Link className="brand" href="/">
            {cfg.client.farmName || 'New client'}
            <small>Farm OS · MARGIN MARKSMAN × NW AG STRATEGY</small>
          </Link>
          <Nav items={items} />
          <span className="spacer" />
          <Link href="/account" title="Your account">
            {user.name || user.username}
          </Link>
          <form action={signOut}>
            <button type="submit">Sign out</button>
          </form>
        </div>
      </header>
      <main className="wrap">
        {user.mustChange && (
          <div className="notice">
            You’re using a temporary password. <Link href="/account">Set your own password</Link>.
          </div>
        )}
        {children}
      </main>
      <Footer />
    </>
  );
}
