import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // file-type loads its Node tokenizer dynamically; retain native package resolution.
  serverExternalPackages: ["pdfkit", "sharp", "file-type"],
  outputFileTracingIncludes: {
    "/api/attachments/upload/*": ["./node_modules/strtok3/**/*"],
    "/api/checklists/*": [
      "./node_modules/@fontsource/noto-sans/files/noto-sans-latin-{400,700}-normal.woff",
      "./node_modules/pdfkit/js/data/**/*",
      "./node_modules/pdfkit/js/standard-fonts/**/*",
    ],
    "/api/equipment/*": [
      "./node_modules/@fontsource/noto-sans/files/noto-sans-latin-{400,700}-normal.woff",
      "./node_modules/pdfkit/js/data/**/*",
      "./node_modules/pdfkit/js/standard-fonts/**/*",
    ],
  },
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  reactStrictMode: true,
  devIndicators: false,
  // CI already runs the blocking typecheck; local builds require it separately.
  typescript: { ignoreBuildErrors: true },
  experimental: {
    serverSourceMaps: true,
    turbopackFileSystemCacheForBuild: process.env.CI !== "true",
  },
  logging: { incomingRequests: false, fetches: { fullUrl: false } },
  async headers() {
    return [
      "/checklists/:path*",
      "/api/checklists/:path*",
      "/dashboard",
      "/my-space",
      "/assignments",
      "/api/assignments/:path*",
      "/api/search",
      "/invitation/:path*",
      "/reset-password",
      "/verify-email",
      "/api/auth/:path*",
      "/api/invitations/:path*",
      "/api/mfa/:path*",
      "/mfa/:path*",
      "/profile/:path*",
      "/employees/:path*",
      "/references/:path*",
      "/admin/:path*",
      "/api/employees/:path*",
      "/api/equipment/:path*",
      "/equipment/:path*",
      "/my-equipment",
      "/scan",
      "/software/:path*",
      "/subscriptions/:path*",
      "/invoices/:path*",
      "/licenses/:path*",
      "/accounts/:path*",
      "/my-software",
      "/my-accounts",
      "/api/licenses/:path*",
      "/api/subscriptions/:path*",
      "/api/accounts/:path*",
    ].map((source) => ({
      source,
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "no-store" },
      ],
    }));
  },
  turbopack: { root: process.cwd() },
};

export default nextConfig;
