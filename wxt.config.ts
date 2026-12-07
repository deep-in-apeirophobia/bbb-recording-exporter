import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Mediabunny is large but only loaded by the export page.
  vite: () => ({ build: { chunkSizeWarningLimit: 1024 } }),
  manifest: {
    name: 'BBB Recording Exporter',
    description:
      'Export BigBlueButton recordings to a single video: slides + audio, optional webcam and a chat overlay.',
    permissions: ['activeTab', 'storage'],
    // Requested at runtime for the BBB server the user is exporting from.
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: { default_title: 'Export BBB recording' },
  },
});
