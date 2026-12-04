import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      { source: "/matrix", destination: "/", permanent: true },
      { source: "/matrix/beta", destination: "/beta", permanent: true },
      { source: "/matrix/oauth/start", destination: "/auth/matrix/start", permanent: false },
      { source: "/matrix/signout", destination: "/auth/matrix/signout", permanent: false },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/matrix-releases/:feed(pc-pilot|pc-pilot-v2)/artifacts/:sha([0-9a-f]{64}).msi",
        destination:
          "https://eag9oedi9a2qu4zn.public.blob.vercel-storage.com/matrix-launchers/:feed/artifacts/:sha.msi",
      },
    ];
  },
};

export default nextConfig;
