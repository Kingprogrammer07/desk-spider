// Re-encodes the textures of every model in public/models as KTX2 (Basis Universal):
// UASTC + zstd for normal maps (detail matters), ETC1S for the rest. KTX2 stays
// compressed on the GPU (~4-8x less memory than PNG). Needs KTX-Software's `ktx` /
// `toktx` on PATH (https://github.com/KhronosGroup/KTX-Software/releases).
// Run after replacing a model with a new export: npm run models:compress
import { execFileSync } from 'node:child_process';
import { readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'public/models';
const cli = join('node_modules', '.bin', process.platform === 'win32' ? 'gltf-transform.cmd' : 'gltf-transform');
const run = (args) => execFileSync(cli, args, { stdio: 'inherit', shell: process.platform === 'win32' });

for (const file of readdirSync(dir).filter((f) => f.endsWith('.glb'))) {
  const src = join(dir, file);
  const tmp = join(dir, `${file}.tmp.glb`);
  const out = join(dir, `${file}.out.glb`);
  run(['uastc', src, tmp, '--slots', 'normalTexture', '--level', '2', '--zstd', '18']);
  run(['etc1s', tmp, out, '--slots', '!normalTexture', '--quality', '192']);
  rmSync(tmp);
  renameSync(out, src);
  console.log(`compressed ${file}`);
}
