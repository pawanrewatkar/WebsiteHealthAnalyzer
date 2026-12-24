import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import Script from 'next/script';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });

export const metadata: Metadata = {
  title: 'Website Health Analyzer',
  description: 'Check website health: page speed on Mobile and Desktop (Google PageSpeed Insights) and a website audit for UI issues, functional defects and improvement suggestions, with Excel and PDF reports.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="font-sans">
        {children}
        <Script src="/snow.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
