import "./public.css";
import { connection } from "next/server";

import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Truthboard',
  description: 'Evidence first. People decide.',
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await connection();

  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
