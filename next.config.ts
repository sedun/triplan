import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 서비스 워커는 항상 최신본을 받아야 오프라인 캐시가 갱신된다
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
