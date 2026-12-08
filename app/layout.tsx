import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '3D Ghost Model Studio',
  description: 'Design, sew, and customize 3D garments in the Design Workbench.',
  icons: { icon: '/favicon.svg' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
