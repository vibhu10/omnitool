import { defineConfig } from 'vite'
import path from 'node:path'
import electron from 'vite-plugin-electron/simple'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [
    {
      name: 'omnitool-production-csp',
      apply: 'build',
      transformIndexHtml: (html) => html
        .replace("script-src 'self' 'unsafe-inline'", "script-src 'self'")
        .replace("connect-src 'self' ws://localhost:* ws://127.0.0.1:*", "connect-src 'self'"),
    },
    react(),
    electron({
      main: {
        entry: 'electron/main.ts',
        vite: { build: { rollupOptions: { external: ['onnxruntime-node'] } } },
        onstart(options) {
          if (!process.env.OMNITOOL_BROWSER_ONLY) options.startup()
        },
      },
      preload: {
        input: path.join(__dirname, 'electron/preload.ts'),
        vite: {
          build: {
            rollupOptions: { output: { format: 'cjs', entryFileNames: 'preload.cjs' } },
          },
        },
      },
    }),
  ],
})
