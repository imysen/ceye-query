import { pinyin } from 'pinyin-pro';
import { randomBytes } from 'node:crypto';

export function nameIndex(name: string) {
  const parts = pinyin(name, { surname: 'head', type: 'array', toneType: 'none', v: true });
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return [normalize(parts.join('')), normalize(parts.map((s) => s[0]).join(''))] as const;
}
export const revision = () => randomBytes(16).toString('hex');
