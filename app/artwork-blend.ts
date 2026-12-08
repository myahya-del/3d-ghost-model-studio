const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

function vividLight(base: number, top: number) {
  if (top < .5) {
    if (base === 1) return 1;
    return top === 0 ? 0 : 1 - Math.min(1, (1 - base) / (2 * top));
  }
  if (base === 0) return 0;
  return top === 1 ? 1 : Math.min(1, base / (2 - 2 * top));
}

const channelBlends = {
  'linear-burn': (base: number, top: number) => Math.max(0, base + top - 1),
  'linear-dodge': (base: number, top: number) => Math.min(1, base + top),
  'vivid-light': vividLight,
  'linear-light': (base: number, top: number) => clamp01(base + 2 * top - 1),
  'pin-light': (base: number, top: number) => top < .5 ? Math.min(base, 2 * top) : Math.max(base, 2 * top - 1),
  'hard-mix': (base: number, top: number) => Number(base + top >= 1),
};
export const EXTRA_BLENDS = ['linear-burn', 'linear-dodge', 'darker-color', 'lighter-color', 'vivid-light',
  'linear-light', 'pin-light', 'hard-mix'] as const;
type ExtraBlend = typeof EXTRA_BLENDS[number];
export const isExtraBlend = (name: string): name is ExtraBlend => EXTRA_BLENDS.includes(name as ExtraBlend);

export function compositeBlend(ctx: CanvasRenderingContext2D, layer: HTMLCanvasElement, mode: ExtraBlend, opacity: number) {
  const { width, height } = layer;
  const source = layer.getContext('2d')!.getImageData(0, 0, width, height).data;
  const backdrop = ctx.getImageData(0, 0, width, height);
  const pixels = backdrop.data;
  const blend = mode === 'darker-color' || mode === 'lighter-color' ? undefined : channelBlends[mode];
  for (let i = 0; i < pixels.length; i += 4) {
    const topAlpha = source[i + 3] / 255 * opacity;
    if (!topAlpha) continue;
    const baseAlpha = pixels[i + 3] / 255;
    const alpha = topAlpha + baseAlpha * (1 - topAlpha);
    const baseSum = pixels[i] + pixels[i + 1] + pixels[i + 2];
    const topSum = source[i] + source[i + 1] + source[i + 2];
    const keepTop = mode === 'darker-color' ? topSum < baseSum : topSum > baseSum;
    for (let channel = i; channel < i + 3; channel++) {
      const b = pixels[channel] / 255, s = source[channel] / 255;
      const mixed = blend ? blend(b, s) : keepTop ? s : b;
      pixels[channel] = 255 * ((1 - baseAlpha) * topAlpha * s +
        (1 - topAlpha) * baseAlpha * b + topAlpha * baseAlpha * mixed) / alpha;
    }
    pixels[i + 3] = alpha * 255;
  }
  ctx.putImageData(backdrop, 0, 0);
}
