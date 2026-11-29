import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

/** Content Security Policy as a meta tag (GitHub Pages cannot send headers). Scripts only
 *  from this site; network calls only to the GIWA RPC; no plugins, no foreign forms. */
function csp(rpc: string): Plugin {
  const rpcOrigin = new URL(rpc).origin;
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self'",
    `connect-src 'self' ${rpcOrigin}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
  return {
    name: "ondol-csp",
    apply: "build",
    transformIndexHtml: (html) => html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="strict-origin-when-cross-origin" />`),
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const rpc = env.VITE_ONDOL_RPC || "https://sepolia-rpc.giwa.io";
  return {
    base: "./",
    plugins: [react(), ...(rpc.startsWith("http://localhost") ? [] : [csp(rpc)])],
    build: { target: "es2022", chunkSizeWarningLimit: 2500 },
  };
});
