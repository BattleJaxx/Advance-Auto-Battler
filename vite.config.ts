import { defineConfig } from 'vite';

// Relative base so the build works both locally and under the GitHub Pages
// sub-path (https://battlejaxx.github.io/Advance-Auto-Battler/).
export default defineConfig({
  base: './',
});
