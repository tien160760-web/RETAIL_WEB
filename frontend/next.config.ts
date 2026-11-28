import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/api/:path*",
          destination: "http://127.0.0.1:8012/api/:path*",
        },
        {
          source: "/health",
          destination: "http://127.0.0.1:8012/health",
        },
      ],
    };
  },
};

export default nextConfig;
