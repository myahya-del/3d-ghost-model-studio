export const TECH_PACK_VIEWS = ['front', 'back', 'side'] as const;
export type TechPackView = typeof TECH_PACK_VIEWS[number];
export type TechPackImages = Partial<Record<TechPackView, string>>;
export type TechPackCallout = { id: string; view: TechPackView; label: string; x: number; y: number };
export type TechPackSwatch = { url: string; name: string };
export type DecorationSpec = {
  name: string; method: 'Print' | 'Embroidery'; position: string; widthMm: number; heightMm: number;
  acrossMm?: number; upMm: number; angle: number; rotation: number; estimated: boolean;
  repeat?: number; stitches?: number; threads?: ReadonlyArray<{color: string; stitches: number}>;
};
const pngOrPhoto = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

const escape = (value: unknown) => String(value).replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const color = (value: string) => /^#[0-9a-f]{6}$/i.test(value) ? value : '#202020';

export function readCallouts(value: unknown): TechPackCallout[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 60) throw Error('Invalid garment callouts');
  const ids = new Set<string>();
  return value.map(callout => {
    if (!callout || typeof callout.id !== 'string' || ids.has(callout.id) || !TECH_PACK_VIEWS.includes(callout.view) ||
      typeof callout.label !== 'string' || callout.label.length > 180 ||
      ![callout.x, callout.y].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) {
      throw Error('Invalid garment callout');
    }
    ids.add(callout.id);
    return { id: callout.id, view: callout.view, label: callout.label, x: callout.x, y: callout.y };
  });
}

export function readSwatch(value:unknown):TechPackSwatch|undefined {
  if(value===undefined)return;
  const swatch=value as TechPackSwatch;
  if(!swatch || typeof swatch.url!=='string'||swatch.url.length>6000000||!pngOrPhoto.test(swatch.url)||
    typeof swatch.name!=='string'||swatch.name.length>150)throw Error('Invalid fabric swatch');
  return {url:swatch.url,name:swatch.name};
}

type Pack = {
  title: string; style: string; code: string; fabric: string; gsm: number; shell: string; thread: string; notes: string;
  views: TechPackImages; callouts: TechPackCallout[];
  sizeUnit: string; sizeColumns: string[]; sizeRows: unknown[][]; materials: unknown[][];
  swatch?: TechPackSwatch;
  construction?: string;
  decorations?: DecorationSpec[];
};

function table(columns: string[], entries: unknown[][]) {
  const head = columns.map(h => `<th scope="col">${escape(h)}</th>`).join('');
  const rows = entries.map(row => `<tr>${row.map(value => `<td>${escape(value)}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

export function illustratedTechPack(pack: Pack) {
  const views = TECH_PACK_VIEWS.flatMap(view => {
    const src = pack.views[view];
    if (!src || !pngOrPhoto.test(src)) return [];
    const pins = pack.callouts.flatMap((pin, index) => pin.view === view && pin.label.trim()
      ? [`<span class="pin" style="left:${pin.x}%;top:${pin.y}%" title="${escape(pin.label)}">${index + 1}</span>`]
      : []).join('');
    return [`<figure><div class="view"><img src="${src}" alt="${view} garment view">${pins}</div><figcaption>${view}</figcaption></figure>`];
  }).join('');
  const labels = pack.callouts.flatMap((pin, index) => pin.label.trim() && pack.views[pin.view]
    ? [`<li value="${index + 1}"><strong>${pin.view}</strong> ${escape(pin.label)}</li>`] : []).join('');
  const sample = readSwatch(pack.swatch);
  const decorations = pack.decorations ?? [];
  const mm = (value: number) => Math.round(value * 10) / 10;
  const decorationRows = decorations.map(item => [
    item.name, item.method, item.position,
    `${mm(item.widthMm)} × ${mm(item.heightMm)}${item.estimated ? ' (approx.)' : ''}`,
    `${item.upMm < 0 ? `${mm(-item.upMm)} below` : `${mm(item.upMm)} above`} center${item.acrossMm ? `, ${mm(item.acrossMm)} across` : ''}`,
    `${mm(item.angle)}° around · ${mm(item.rotation)}° design rotation`,
    item.method === 'Embroidery' ? `${item.stitches?.toLocaleString() ?? '–'} stitches` : `${item.repeat ?? 1}× repeat`,
  ]);
  const threadLists = decorations.flatMap(item => item.threads?.length ? [
    `<div class="thread-sequence"><h3>${escape(item.name)} · thread order</h3><ol>${item.threads.map(thread =>
      `<li><i class="swatch" style="background:${color(thread.color)}"></i>${escape(thread.color)} · ${thread.stitches.toLocaleString()} stitches</li>`
    ).join('')}</ol></div>`,
  ] : []).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(pack.title)} — 3D Ghost Model Studio Tech Pack</title>
<style>
  body{font:14px/1.5 system-ui,sans-serif;color:#252621;max-width:1100px;margin:36px auto;padding:0 24px}
  h1{font-size:32px;line-height:1.15;margin:20px 0 4px}h2{font-size:18px;margin-bottom:6px}
  .sub{margin-top:0;color:#555}.garment-views{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
  figure{margin:0}.view{position:relative;background:#f1eee8;aspect-ratio:1}
  .view img{display:block;width:100%;height:100%;object-fit:contain}figcaption{font-weight:650;text-transform:capitalize;margin-top:5px}
  .pin{position:absolute;transform:translate(-50%,-50%);width:22px;height:22px;display:grid;place-items:center;
    background:#eef29b;color:#191b12;border:1px solid #282820;border-radius:50%;font-size:11px;font-weight:700}
  .swatches{display:flex;flex-wrap:wrap;gap:10px 20px;padding:10px 0}.swatch{display:inline-block;width:22px;height:22px;
    vertical-align:middle;margin-right:6px;border:1px solid #a4a49a;border-radius:3px}
  .fabric-photo img{display:block;max-width:160px;max-height:120px;object-fit:contain;border-radius:3px}
  table{border-collapse:collapse;width:100%;margin:8px 0 18px}th,td{border:1px solid #bbb;padding:7px;text-align:left}
  th{background:#f1eee8}section{break-inside:avoid}li strong{text-transform:capitalize;margin-right:.3em}
  .thread-sequence{display:inline-block;vertical-align:top;padding-right:22px}.thread-sequence h3{font-size:14px;margin:0}.thread-sequence ol{margin:6px 0 16px;padding-left:25px}
  @media(max-width:560px){.garment-views{grid-template-columns:1fr}body{padding:0 10px}td,th{padding:4px}}
  @media print{button{display:none}body{margin:10mm;padding:0}*{print-color-adjust:exact}}
</style></head><body>
<button type="button" onclick="window.print()">Print / Save as PDF</button>
<header><h1>${escape(pack.title)}</h1><p class="sub">${escape(pack.code)} · ${escape(pack.style)}</p></header>
<section><h2>Garment views</h2><div class="garment-views">${views}</div>${labels ? `<ol>${labels}</ol>` : ''}</section>
<section><h2>Fabric and trims</h2><p>${escape(pack.fabric)} · ${pack.gsm} GSM</p>
<div class="swatches"><span><i class="swatch" style="background:${color(pack.shell)}"></i>Shell ${escape(pack.shell)}</span>
<span><i class="swatch" style="background:${color(pack.thread)}"></i>Thread ${escape(pack.thread)}</span></div>
${sample ? `<figure class="fabric-photo"><img src="${sample.url}" alt="Fabric swatch"><figcaption>${escape(sample.name)}</figcaption></figure>` : ''}</section>
${decorationRows.length ? `<section><h2>Print and embroidery placement</h2>
<p>Offsets are relative to the center of the garment preview. Positive across offsets move right as viewed from the listed side. Print dimensions describe the projection area before clipping to the garment.${decorations.some(item => item.estimated) ? ' Approximate placement uses an estimated model scale. Check these offsets on a physical sample.' : ''}</p>
${table(['Design', 'Method', 'Placement guide', 'Size (mm)', 'Offsets (mm)', 'Angles', 'Production'], decorationRows)}${threadLists}</section>` : ''}
${pack.notes || pack.construction ? `<section><h2>Construction and sampling notes</h2>
${pack.construction ? `<p>${escape(pack.construction)}</p>` : ''}
${pack.notes ? `<p>${escape(pack.notes).replace(/\n/g, '<br>')}</p>` : ''}</section>` : ''}
<section><h2>Graded size chart (${escape(pack.sizeUnit)})</h2>${table(pack.sizeColumns, pack.sizeRows)}</section>
<section><h2>Bill of materials</h2>${table(['Item', 'Specification', 'Quantity', 'Unit'], pack.materials)}</section>
</body></html>`;
}
