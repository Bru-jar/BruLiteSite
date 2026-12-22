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
        source: "/matrix-releases/pc-pilot-v2/artifacts/:sha([0-9a-f]{64}).msi",
        destination: process.env.MATRIX_LAUNCHER_STORAGE === "r2"
          ? "https://downloads.matrixclient.net/matrix-launchers/pc-pilot-v2/artifacts/:sha.msi"
          : "https://eag9oedi9a2qu4zn.public.blob.vercel-storage.com/matrix-launchers/pc-pilot-v2/artifacts/:sha.msi",
      },
    ];
  },
};

export default nextConfig;
