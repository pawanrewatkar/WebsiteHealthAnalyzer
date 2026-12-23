import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Security headers on every response: no framing (clickjacking), HTTPS only, no MIME sniffing, limited referrer.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
  // Pin the project root (prevents Next.js picking up lockfiles from parent folders).
  turbopack: { root: process.cwd() },
  // Headless Chrome packages used by the Website Audit must not be bundled.
  serverExternalPackages: ['@sparticuz/chromium', 'playwright-core'],
  // The serverless Chromium binary is read from disk at runtime, so Vercel must be told to upload it.
  outputFileTracingIncludes: { '/api/audit': ['./node_modules/@sparticuz/chromium/bin/**', './node_modules/playwright-core/**', './node_modules/axe-core/axe.min.js'] },
};

export default nextConfig;
