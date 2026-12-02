import BidPortal from './portal.js';
import Footer from '../../components/footer.js';

export const metadata = { title: 'Request for prices', robots: { index: false, follow: false } };

export default async function BidPage({ params }) {
  const { code } = await params;
  return (
    <div className="bp">
      <BidPortal code={code} />
      <Footer />
    </div>
  );
}
