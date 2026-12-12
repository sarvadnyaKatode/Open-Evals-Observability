import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["pg", "@clickhouse/client", "ioredis", "@aws-sdk/client-s3"],
};

export default config;
