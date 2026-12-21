// 可设种子的随机数。状态只是一个 uint32，保存在 GameState 中，因此引擎保持纯函数。

export interface RngHolder {
  rng: number;
}

export function seedToState(seed: string | number): number {
  // FNV-1a；数字与同样写法的字符串等价，方便命令行传参
  let h = 0x811c9dc5;
  for (const ch of String(seed)) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32，返回 [0,1)。 */
export function nextFloat(holder: RngHolder): number {
  holder.rng = (holder.rng + 0x6d2b79f5) >>> 0;
  let t = holder.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function nextInt(holder: RngHolder, n: number): number {
  return Math.floor(nextFloat(holder) * n);
}

/** 返回洗匀后的新数组。 */
export function shuffled<T>(holder: RngHolder, items: readonly T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = nextInt(holder, i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
