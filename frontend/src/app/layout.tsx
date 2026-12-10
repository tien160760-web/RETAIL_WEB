import type { Metadata } from "next";
import "../index.css";

export const metadata: Metadata = {
  title: "RETAIL_WEB - Multi-Branch Retail System",
  description: "Customer storefront and retail management system",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body className="bg-[#E6EEF9] text-[#0F172A] antialiased">
        {children}
      </body>
    </html>
  );
}
