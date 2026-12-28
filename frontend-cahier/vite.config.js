import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer, defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const backend = "http://localhost:8080";

// Dev only: mount the previous UI from ../frontend at /old, as the Go server does.
function legacyFrontend() {
  const root = fileURLToPath(new URL("../frontend", import.meta.url));
  return {
    name: "legacy-frontend",
    apply: "serve",
    async configureServer(server) {
      if (!existsSync(`${root}/index.html`) || process.env.VITEST) return;
      const legacy = await createServer({
        configFile: false,
        root,
        base: "/old/",
        appType: "spa",
        cacheDir: `${root}/node_modules/.vite-old`,
        server: { middlewareMode: true, hmr: { server: server.httpServer, path: "__hmr" } },
      });
      server.httpServer?.on("close", () => legacy.close());
      server.middlewares.use((req, res, next) => {
        const path = req.url.split("?")[0];
        if (path === "/old") req.url = "/old/" + req.url.slice(4);
        else if (!path.startsWith("/old/")) return next();
        legacy.middlewares(req, res, next);
      });
    },
  };
}

export default defineConfig({
  plugins: [
    legacyFrontend(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: false,
      includeAssets: ["icons/icon.svg"],
      manifest: {
        name: "Info Links: CNAM Liban course materials",
        short_name: "Info Links",
        description: "TD, cours, past exams and sessions for every CNAM Liban computer science course.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#1532c6",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png}"],
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//, /^\/old(\/|$)/, /^\/admin/, /^\/courses?(\/|$)/, /^\/program\//, /^\/sitemap/, /^\/robots/],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.endsWith(".woff2"),
            handler: "CacheFirst",
            options: { cacheName: "il-fonts", expiration: { maxEntries: 30 } },
          },
          {
            urlPattern: ({ url }) => ["/api/content", "/api/services", "/api/checklists"].includes(url.pathname),
            handler: "NetworkFirst",
            options: { cacheName: "il-api", networkTimeoutSeconds: 4 },
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      "/api": backend,
      "/robots.txt": backend,
      "/sitemap.xml": backend,
      "/courses": backend,
      "/course": backend,
      "/program": backend,
    },
  },
  test: {
    environment: "happy-dom",
  },
});
