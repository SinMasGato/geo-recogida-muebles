import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');

describe('PWA', () => {
  it('declara los iconos 192 y 512 en el manifest', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8')
    ) as { icons?: Array<{ src: string; sizes: string; type: string }> };

    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }),
        expect.objectContaining({ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }),
      ])
    );
  });

  it('incluye los iconos y el service worker en public/', () => {
    for (const file of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'sw.js']) {
      expect(fs.existsSync(path.join(PUBLIC_DIR, file)), `${file} no existe`).toBe(true);
    }
  });

  it('los iconos son PNG validos', () => {
    const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const file of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
      const head = fs.readFileSync(path.join(PUBLIC_DIR, file)).subarray(0, 8);
      expect(head.equals(signature), `${file} no es un PNG`).toBe(true);
    }
  });
});
