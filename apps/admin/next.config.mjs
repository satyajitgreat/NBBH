import path from "node:path";
const api = process.env.NBBH_WEB_API || "http://127.0.0.1:4100";
if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(api))
  throw Error("Invalid private API origin");
export default {
  poweredByHeader: false,
  reactStrictMode: true,
  outputFileTracingRoot: path.resolve(import.meta.dirname, "../.."),
  turbopack: { root: path.resolve(import.meta.dirname, "../..") },
  experimental: { cpus: 2, externalDir: true },
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: api + "/api/v1/:path*" }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; form-action 'self'; object-src 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'" +
              (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
          },
        ],
      },
    ];
  },
};
