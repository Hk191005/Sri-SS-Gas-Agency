import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

function enforceProductionSupabaseConfig(): Plugin {
  return {
    name: 'enforce-production-supabase-config',
    configResolved(config) {
      if (config.command !== 'build') return;
      const isStrictProduction =
        process.env.CONTEXT === 'production' ||
        process.env.PRODUCTION_BUILD_STRICT === 'true';

      if (!isStrictProduction) return;

      const url = (process.env.VITE_SUPABASE_URL || '').trim();
      const key = (process.env.VITE_SUPABASE_ANON_KEY || '').trim();
      const lowerUrl = url.toLowerCase();
      const lowerKey = key.toLowerCase();

      if (
        !url ||
        !url.startsWith('https://') ||
        lowerUrl.includes('placeholder') ||
        lowerUrl.includes('your-project') ||
        lowerUrl.includes('your-supabase-project')
      ) {
        throw new Error(
          '[SECURITY GATE] Refusing strict production build with missing, HTTP, or placeholder VITE_SUPABASE_URL.'
        );
      }

      if (
        !key ||
        key.length < 20 ||
        lowerKey.includes('placeholder') ||
        lowerKey.includes('your-anon-key') ||
        /service_role|sb_secret_/i.test(key)
      ) {
        throw new Error(
          '[SECURITY GATE] Refusing strict production build with missing, placeholder, or private VITE_SUPABASE_ANON_KEY.'
        );
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  build: {
    sourcemap: false,
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/react-router')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/@supabase/')) {
            return 'vendor-supabase';
          }
          if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-')) {
            return 'vendor-charts';
          }
        },
      },
    },
  },
  plugins: [
    enforceProductionSupabaseConfig(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['assets/sri-ss-gas-agency-logo.png'],
      workbox: {
        cleanupOutdatedCaches: true,
        navigateFallbackDenylist: [/^\/api\//, /^\/rest\//, /^\/auth\//, /^\/storage\//, /^\/functions\//],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/(?:rest|auth|storage|functions)\/.*/i,
            handler: 'NetworkOnly',
          },
        ],
      },
      manifest: {
        name: 'SRI SS GAS AGENCY',
        short_name: 'SRI SS GAS',
        description: 'Gas Agency Management System for SRI SS GAS AGENCY',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: '/assets/sri-ss-gas-agency-logo.png',
            sizes: '192x192 512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ]
})
