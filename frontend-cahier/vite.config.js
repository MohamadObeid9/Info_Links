import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const backend = "http://localhost:8080";

export default defineConfig({
  plugins: [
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
        navigateFallbackDenylist: [/^\/api\//, /^\/admin/, /^\/courses?(\/|$)/, /^\/program\//, /^\/sitemap/, /^\/robots/],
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
