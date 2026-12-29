import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Relative links, so the built site works at any address, including a subfolder.
  base: './',
  build: {
    // Vite only builds index.html unless it's told about other pages.
    rolldownOptions: { input: ['index.html', 'by-hand.html'] },
  },
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
})
