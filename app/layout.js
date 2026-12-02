import './styles.css';

export const metadata = {
  title: 'Farm OS | MARGIN MARKSMAN × NW AG STRATEGY',
  description: 'Client farm operations: procurement bids, irrigation scheduling and farm maps.',
  robots: { index: false, follow: false },
};

export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#1f3011' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
