import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Builds one self-contained index.html (JS + CSS inlined) so it can be
// opened from disk or hosted anywhere without a server.
export default defineConfig({
  base: './', // works under a sub-path such as GitHub Pages' /<repo>/
  plugins: [viteSingleFile()],
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
