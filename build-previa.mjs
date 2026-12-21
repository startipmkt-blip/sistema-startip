// Build estático da prévia (modo demonstração, rotas por #, caminhos relativos).
import { build } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
process.chdir(dir);
await build({ root: dir, base: './', envDir: path.join(dir, '.demo-env'), build: { outDir: path.join(dir, 'dist-previa'), emptyOutDir: true } });
