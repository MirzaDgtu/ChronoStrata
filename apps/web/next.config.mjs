import { fileURLToPath } from "node:url";
export default {
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  agentRules: false,
  devIndicators: false,
  experimental: { agentUpgrade: false, proxyClientMaxBodySize: "34mb" },
  logging: { incomingRequests: false },
};
