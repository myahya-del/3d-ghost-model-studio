export const MAX_ARTWORK = 8;

export const FABRIC_OPTIONS = {
  cotton: { label: 'Cotton', roughness: 0.9, metalness: 0 },
  polyester: { label: 'Polyester', roughness: 0.48, metalness: 0.015 },
  fleece: { label: 'Fleece', roughness: 0.97, metalness: 0 },
  denim: { label: 'Denim', roughness: 0.82, metalness: 0 },
  spandex: { label: 'Spandex', roughness: 0.34, metalness: 0.025 },
};

export function mixFabric(primary, secondary, secondaryPercent, fabrics = FABRIC_OPTIONS) {
  const first = Object.hasOwn(fabrics, primary) ? fabrics[primary] : FABRIC_OPTIONS.cotton;
  const second = Object.hasOwn(fabrics, secondary) ? fabrics[secondary] : FABRIC_OPTIONS.polyester;
  const percent = Number.isFinite(secondaryPercent) ? secondaryPercent : 0;
  const proportion = Math.min(100, Math.max(0, percent)) / 100;
  return {
    roughness: first.roughness * (1 - proportion) + second.roughness * proportion,
    metalness: first.metalness * (1 - proportion) + second.metalness * proportion,
  };
}

export function selectArtworkFiles(files, alreadyAdded) {
  const supported = new Set(['image/png', 'image/jpeg', 'image/webp']);
  const candidates = Array.from(files);
  const valid = candidates.filter(file => supported.has(file.type));
  const available = Math.max(0, MAX_ARTWORK - alreadyAdded);
  const message = valid.length < candidates.length ? 'Choose a PNG, JPG, or WebP image.'
    : valid.length > available ? 'You can add up to eight prints.' : '';
  return { accepted: valid.slice(0, available), message };
}
