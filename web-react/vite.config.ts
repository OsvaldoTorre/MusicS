import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// El servidor real corre en :3000 y el nginx de producción proxea /api/.
// En desarrollo Vite hace lo mismo, así el frontend React habla con la
// misma API que el frontend vanilla sin tocar el servidor.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
  preview: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
});
