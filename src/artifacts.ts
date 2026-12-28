import { createHash } from 'node:crypto';
import { mkdir, readdir, lstat, writeFile, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}
export function pngDimensions(buffer: Buffer) {
  if (buffer.length < 24 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || buffer.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('Invalid PNG header');
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

export class ArtifactDirectory {
  private constructor(private readonly root: string) {}
  static async open(out: string) {
    const root = resolve(out);
    await mkdir(root, { recursive: true });
    if (!(await lstat(root)).isDirectory() || (await readdir(root)).length !== 0) {
      throw new Error('Output directory must be empty and must not be a symbolic link.');
    }
    return new ArtifactDirectory(root);
  }
  async directory(name: string) { await mkdir(join(this.root, name)); }
  async write(path: string, contents: string | Buffer) {
    await writeFile(join(this.root, path), contents, { flag: 'wx' });
    return path;
  }
  async json(path: string, value: unknown) {
    return this.write(path, JSON.stringify(value, null, 2) + '\n');
  }
  async finish(manifest: unknown, name: 'manifest.json' | 'comparison.json' = 'manifest.json') {
    // The initial manifest is reserved with wx. If interrupted, it remains incomplete.
    await this.json('.manifest.tmp', manifest);
    await rename(join(this.root, '.manifest.tmp'), join(this.root, name));
  }
}
