import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@imgly/background-removal"],
  webpack: (config) => {
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      "onnxruntime-web$": path.resolve(__dirname, "node_modules/onnxruntime-web/dist/ort.wasm.min.js"),
      "onnxruntime-web/webgpu$": path.resolve(__dirname, "node_modules/onnxruntime-web/dist/ort.webgpu.min.js")
    };
    return config;
  }
};

export default nextConfig;
