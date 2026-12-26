import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import babel from "@rolldown/plugin-babel";
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { nitro } from "nitro/vite";

export default defineConfig({
  server: {
    // Keep in sync with `DEFAULT_DEV_APP_ORIGIN` in `src/lib/auth-app-origin.ts` (SSR auth baseURL fallback).
    port: 3001,
  },
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [
    tailwindcss(),
    tanstackStart(),
    // Vercel only gets what is in the build output. Nitro bundles every dependency into it, except
    // these, which it copies to the output's `node_modules` because they fail when bundled.
    nitro({
      preset: "vercel",
      // Nitro would write "bun1.x", which Vercel runs as Bun 1.3.14. That version has no `node:sqlite`.
      // Keep in sync with `bunVersion` in `vercel.json`.
      vercel: { functions: { runtime: "bun1.4.x" } },
      traceDeps: ["react", "tslib"],
    }),
    viteReact(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
});
