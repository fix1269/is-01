import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

function collectHtmlInputs(rootDir: string): Record<string, string> {
  const inputs: Record<string, string> = {
    main: path.resolve(rootDir, 'index.html'),
  };
  const pagesDir = path.resolve(rootDir, 'pages');
  if (!fs.existsSync(pagesDir)) {
    return inputs;
  }
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.html')) {
        const rel = path.relative(rootDir, full).replace(/\.html$/, '').replace(/[\\/]/g, '_');
        inputs[rel] = full;
      }
    }
  };
  walk(pagesDir);
  return inputs;
}

export default defineConfig(() => {
  return {
    plugins: [
      {
        name: 'copy-static-pwa-assets',
        configureServer(server) {
          const cmapsDir = path.resolve(__dirname, 'node_modules/pdfjs-dist/cmaps');
          const fontsDir = path.resolve(__dirname, 'node_modules/pdfjs-dist/standard_fonts');
          server.middlewares.use((req, res, next) => {
            const urlPath = (req.url || '').split('?')[0];
            let baseDir: string | null = null;
            let relPath = '';
            if (urlPath.startsWith('/assets/pdfjs/cmaps/')) {
              baseDir = cmapsDir;
              relPath = decodeURIComponent(urlPath.slice('/assets/pdfjs/cmaps/'.length));
            } else if (urlPath.startsWith('/assets/pdfjs/standard_fonts/')) {
              baseDir = fontsDir;
              relPath = decodeURIComponent(urlPath.slice('/assets/pdfjs/standard_fonts/'.length));
            }
            if (!baseDir || !relPath || relPath.includes('..') || relPath.includes('\\')) {
              next();
              return;
            }
            const resolved = path.resolve(baseDir, relPath);
            if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
              next();
              return;
            }
            const ext = path.extname(resolved).toLowerCase();
            const mime = ext === '.ttf' ? 'font/ttf' : 'application/octet-stream';
            res.setHeader('Content-Type', mime);
            res.setHeader('Cache-Control', 'public, max-age=3600');
            fs.createReadStream(resolved).pipe(res);
          });
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(distDir)) return;

          const copyDirs = ['css', 'assets'];
          for (const dir of copyDirs) {
            const src = path.resolve(__dirname, dir);
            const dest = path.resolve(distDir, dir);
            if (fs.existsSync(src)) {
              fs.cpSync(src, dest, {recursive: true, force: true});
            }
          }

          const pdfjsAssetCopies: Array<[string, string]> = [
            ['node_modules/pdfjs-dist/cmaps', 'assets/pdfjs/cmaps'],
            ['node_modules/pdfjs-dist/standard_fonts', 'assets/pdfjs/standard_fonts'],
          ];
          for (const [srcRel, destRel] of pdfjsAssetCopies) {
            const src = path.resolve(__dirname, srcRel);
            const dest = path.resolve(distDir, destRel);
            if (fs.existsSync(src)) {
              fs.mkdirSync(path.dirname(dest), {recursive: true});
              fs.cpSync(src, dest, {recursive: true, force: true});
            }
          }

          const staticFiles = [
            'js/main.js',
            'js/tool-core.js',
            'manifest.json',
            'sw.js',
          ];
          for (const rel of staticFiles) {
            const src = path.resolve(__dirname, rel);
            const dest = path.resolve(distDir, rel);
            if (fs.existsSync(src)) {
              fs.mkdirSync(path.dirname(dest), {recursive: true});
              fs.copyFileSync(src, dest);
            }
          }
        },
      },
    ],
    optimizeDeps: {
      exclude: ['@imgly/background-removal', 'pdfjs-dist'],
    },
    build: {
      target: 'es2022',
      rollupOptions: {
        input: collectHtmlInputs(__dirname),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
