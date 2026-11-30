import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import '../styles/customer.css';
import { AdminProvider } from '../context/AdminContext';

const inter = Inter({
  subsets: ['latin', 'vietnamese'],
  variable: '--font-inter',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin', 'vietnamese'],
  variable: '--font-jetbrains-mono',
});

export const metadata: Metadata = {
  title: 'RETAIL_WEB · Quản trị Hệ thống Bán hàng Đa chi nhánh',
  description:
    'Phân hệ Frontend Admin (React + Next.js) quản lý sản phẩm, biến thể, danh mục, nhà cung cấp và nhân viên.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="antialiased">
        <AdminProvider>{children}</AdminProvider>
      </body>
    </html>
  );
}
