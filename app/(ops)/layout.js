import Link from 'next/link';
import Nav from '../components/nav.js';
import Footer from '../components/footer.js';
import { config } from '../../lib/runtime.js';
import { requireOperator } from '../../lib/session.js';
import { signOut } from './actions.js';

export const dynamic = 'force-dynamic';

export default async function OpsLayout({ children }) {
  await requireOperator();
  const cfg = config();
  const items = [{ href: '/', label: 'Overview' }];
  if (cfg.modules.procurement) items.push({ href: '/procurement', label: 'Procurement' });
  if (cfg.modules.irrigation) items.push({ href: '/irrigation', label: 'Irrigation' });
  if (cfg.modules.map) items.push({ href: '/map', label: 'Farm map' });
  items.push({ href: '/setup', label: 'Setup' });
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
          <form action={signOut}>
            <button type="submit">Sign out</button>
          </form>
        </div>
      </header>
      <main className="wrap">{children}</main>
      <Footer />
    </>
  );
}
