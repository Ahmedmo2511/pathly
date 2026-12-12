import type { NextConfig } from "next";

let configuredSupabaseOrigin = "";
try {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    configuredSupabaseOrigin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL)
      .origin;
  }
} catch {
  configuredSupabaseOrigin = "";
}

const connectSources = [
  "'self'",
  "http://127.0.0.1:55321",
  "http://localhost:55321",
  "https://*.supabase.co",
  ...(configuredSupabaseOrigin ? [configuredSupabaseOrigin] : []),
];

const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.youtube.com https://s.ytimg.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://i.ytimg.com",
  "font-src 'self' data:",
  "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com",
  `connect-src ${[...new Set(connectSources)].join(" ")}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          { key: "Content-Security-Policy", value: csp },
        ],
      },
    ];
  },
};

export default nextConfig;
