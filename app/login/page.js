import LoginForm from './form.js';
import Footer from '../components/footer.js';

export const dynamic = 'force-dynamic';

export default function LoginPage() {
  return (
    <>
      <main className="wrap" style={{ maxWidth: 420, paddingTop: '12vh' }}>
        <div className="card">
          <h1>Farm OS</h1>
          <p className="sub">MARGIN MARKSMAN × NW AG STRATEGY</p>
          <LoginForm />
        </div>
      </main>
      <Footer />
    </>
  );
}
