import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://noodl.fireburn.co.uk',
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file' },
});
