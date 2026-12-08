const TILE = 256;
type Draw = (context: CanvasRenderingContext2D) => void;

const grid = (spacing: number, draw: (x: number, y: number) => void) => {
  for (let y = 0; y < TILE; y += spacing) {
    for (let x = 0; x < TILE; x += spacing) draw(x, y);
  }
};

const wrapped = (x: number, y: number, draw: (x: number, y: number) => void) => {
  for (const dx of [-TILE, 0, TILE]) {
    for (const dy of [-TILE, 0, TILE]) draw(x + dx, y + dy);
  }
};

const dot = (c: CanvasRenderingContext2D, x: number, y: number, radius: number) => {
  c.beginPath();
  c.arc(x, y, radius, 0, Math.PI * 2);
  c.fill();
};

const path = (c: CanvasRenderingContext2D, points: number[][], fill = false) => {
  c.beginPath();
  c.moveTo(points[0][0], points[0][1]);
  for (const [x, y] of points.slice(1)) c.lineTo(x, y);
  if (fill) { c.closePath(); c.fill(); } else c.stroke();
};

const stripes = (spacing: number, width: number, horizontal = false): Draw => c => {
  for (let i = 0; i < TILE; i += spacing) {
    if (horizontal) c.fillRect(0, i, TILE, width);
    else c.fillRect(i, 0, width, TILE);
  }
};

const checks = (spacing: number, width: number, alpha = 1): Draw => c => {
  c.globalAlpha = alpha;
  stripes(spacing, width)(c);
  stripes(spacing, width, true)(c);
  c.globalAlpha = 1;
};

const zigzag = (spacing: number, width: number): Draw => c => {
  c.lineWidth = width;
  c.lineJoin = 'round';
  for (let y = -spacing; y < TILE + spacing; y += spacing) {
    const points = [];
    for (let x = -64; x <= TILE + 64; x += 32) points.push([x, y + (Math.abs(x / 32) % 2) * 22]);
    path(c, points);
  }
};

const dots = (spacing: number, radius: number): Draw => c => grid(spacing, (x, y) =>
  dot(c, x + spacing / 2, y + spacing / 2, radius));

const scatter = (seed: number, count: number, draw: (x: number, y: number, n: number) => void) => {
  let state = seed;
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const x = random() * TILE, y = random() * TILE, n = random();
    wrapped(x, y, (wx, wy) => draw(wx, wy, n));
  }
};

const common = {
  Solid: () => {},
  Stripes: stripes(64, 24),
  'Horizontal stripes': stripes(64, 24, true),
  Pinstripes: stripes(32, 3),
  'Rugby stripes': stripes(128, 56, true),
  Gingham: checks(64, 32, .45),
  Checkerboard: (c: CanvasRenderingContext2D) => grid(32, (x, y) => {
    if (((x + y) / 32) % 2) c.fillRect(x, y, 32, 32);
  }),
  Plaid: (c: CanvasRenderingContext2D) => {
    checks(64, 25, .45)(c);
    checks(32, 2)(c);
  },
  Windowpane: checks(128, 4),
  Tattersall: (c: CanvasRenderingContext2D) => {
    checks(64, 4)(c);
    c.save(); c.translate(32, 32);
    c.globalAlpha = .45;
    for (let i = -64; i < TILE; i += 64) {
      c.fillRect(i, -32, 3, TILE); c.fillRect(-32, i, TILE, 3);
    }
    c.restore();
  },
  'Polka dots': dots(64, 13),
  Microdots: dots(32, 4),
  Chevron: zigzag(64, 14),
  Herringbone: (c: CanvasRenderingContext2D) => {
    c.lineWidth = 4;
    for (let y = -32; y <= TILE; y += 16) {
      for (let x = 0; x < TILE; x += 32) {
        path(c, [[x, y], [x + 16, y + 16]]);
        path(c, [[x + 16, y + 20], [x + 32, y + 4]]);
      }
    }
  },
  Houndstooth: (c: CanvasRenderingContext2D) => {
    grid(64, (x, y) => wrapped(x, y, (a, b) => path(c,
      [[a,b+22],[a+22,b],[a+38,b],[a+38,b+14],[a+63,b-11],[a+63,b+4],
       [a+39,b+29],[a+59,b+29],[a+43,b+46],[a+25,b+46],[a+25,b+30],[a,b+55],[a,b+39],[a+17,b+22]], true)));
  },
  Argyle: (c: CanvasRenderingContext2D) => {
    grid(128, (x, y) => wrapped(x, y, (a, b) => {
      path(c, [[a+32,b],[a+64,b+64],[a+32,b+128],[a,b+64]], true);
      path(c, [[a+96,b-64],[a+128,b],[a+96,b+64],[a+64,b]], true);
    }));
    c.globalAlpha = .45; c.lineWidth = 2; c.setLineDash([5, 5]);
    for (let x = -TILE; x <= 2 * TILE; x += 64) {
      path(c, [[x, 0], [x + 128, TILE]]);
      path(c, [[x, 0], [x - 128, TILE]]);
    }
  },
  Camouflage: (c: CanvasRenderingContext2D) => scatter(14, 34, (x, y, n) => {
    c.globalAlpha = n < .4 ? .45 : .85;
    const points = [];
    for (let k = 0; k < 14; k++) {
      const angle = k * Math.PI / 7;
      const radius = 17 + n * 18 + Math.sin(k * 2.6 + n * 7) * 8;
      points.push([x + Math.cos(angle) * radius, y + Math.sin(angle) * radius * .65]);
    }
    path(c, points, true);
  }),
  Floral: (c: CanvasRenderingContext2D) => grid(64, (x, y) => {
    const cx = x + 32, cy = y + 32;
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      dot(c, cx + Math.cos(a) * 13, cy + Math.sin(a) * 13, 7);
    }
    dot(c, cx, cy, 5);
  }),
} satisfies Record<string, Draw>;

const uncommon = {
  Paisley: (c: CanvasRenderingContext2D) => grid(128, (x, y) => {
    c.save(); c.translate(x + 64, y + 64); c.rotate(-.35);
    c.lineWidth = 4;
    c.beginPath(); c.moveTo(19, -49);
    c.bezierCurveTo(-16, -53, -39, -12, -33, 17);
    c.bezierCurveTo(-28, 54, 27, 56, 36, 19);
    c.bezierCurveTo(44, -7, -4, -23, 19, -49);
    c.closePath(); c.stroke();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      dot(c, Math.cos(a) * 14, 13 + Math.sin(a) * 14, 3);
    }
    c.restore();
  }),
  Leopard: (c: CanvasRenderingContext2D) => scatter(8, 37, (x, y, n) => {
    c.lineWidth = 3 + n * 3;
    c.beginPath(); c.ellipse(x, y, 6 + n * 7, 4 + n * 5, n * 5, n * 4, n * 4 + 4.7); c.stroke();
    if (n > .45) dot(c, x, y, 2 + n);
  }),
  Zebra: (c: CanvasRenderingContext2D) => {
    c.lineCap = 'round';
    for (let y = -32; y < TILE + 32; y += 32) {
      const points = [];
      for (let x = -16; x <= TILE + 16; x += 4) points.push([x, y + Math.sin(x * Math.PI / 64 + y * Math.PI / 32) * 10 + Math.sin(x * Math.PI / 32) * 3]);
      c.lineWidth = 7 + 2 * Math.cos(y * Math.PI / 64); path(c, points);
    }
  },
  Ikat: (c: CanvasRenderingContext2D) => grid(64, (x, y) => {
    for (let col = -24; col <= 24; col += 3) {
      const h = (25 - Math.abs(col)) * .78 + Math.cos(col * 2.4) * 3;
      c.fillRect(x + 32 + col, y + 32 - h, 3, h * 2);
    }
  }),
  'Digital camo': (c: CanvasRenderingContext2D) => scatter(22, 64, (x, y, n) => {
    const a = Math.floor(x / 8) * 8, b = Math.floor(y / 8) * 8;
    c.globalAlpha = n < .5 ? .34 : .78;
    c.fillRect(a, b, 16, 16);
    c.fillRect(a + 8, b + 8, n > .4 ? 24 : 16, 16);
    c.fillRect(a - 8, b + 16, 16, 8);
  }),
  'Topographic lines': (c: CanvasRenderingContext2D) => {
    c.lineWidth = 2.2;
    for (let y = -32; y < TILE + 32; y += 16) {
      const points = [];
      for (let x = -8; x <= TILE + 8; x += 4) {
        points.push([x, y + Math.sin(x * Math.PI / 64 + y * Math.PI / 64) * 13 + Math.sin(x * Math.PI / 32) * 4]);
      }
      path(c, points);
    }
  },
  'Art Deco fans': (c: CanvasRenderingContext2D) => grid(64, (x, y) => {
    c.lineWidth = 2.5;
    wrapped(x + 32 + (y % 128 ? 32 : 0), y + 51, (a, b) => {
      for (let r = 9; r <= 31; r += 7) {
        c.beginPath(); c.arc(a, b, r, Math.PI, 2 * Math.PI); c.stroke();
      }
      for (let i = 0; i <= 6; i++) {
        const theta = Math.PI + i * Math.PI / 6;
        path(c, [[a, b], [a + 30 * Math.cos(theta), b + 30 * Math.sin(theta)]]);
      }
    });
  }),
  'Greek key': (c: CanvasRenderingContext2D) => {
    c.lineWidth = 4; c.lineJoin = 'miter';
    grid(64, (x, y) => wrapped(x, y, (a, b) => path(c, [
      [a,b+48],[a+54,b+48],[a+54,b+10],[a+12,b+10],[a+12,b+35],[a+42,b+35],
      [a+42,b+21],[a+25,b+21],[a+25,b+27],
    ])));
  },
  Terrazzo: (c: CanvasRenderingContext2D) => scatter(71, 72, (x, y, n) => {
    c.globalAlpha = .4 + n * .6;
    const r = 2 + n * 11;
    path(c, [[x-r,y-r*.22],[x-r*.25,y+r*.8],[x+r,y+r*.44],[x+r*.5,y-r*.55]], true);
  }),
  'Japanese waves': (c: CanvasRenderingContext2D) => {
    c.lineWidth = 2.7;
    for (let y = 0; y < TILE; y += 32) {
      for (let x = 0; x < TILE; x += 64) {
        wrapped(x + (y % 64 ? 32 : 0), y, (a, b) => {
          for (let r = 8; r <= 31; r += 7) {
            c.beginPath(); c.arc(a, b, r, Math.PI, 2 * Math.PI); c.stroke();
          }
        });
      }
    }
  },
  Sashiko: (c: CanvasRenderingContext2D) => {
    c.lineWidth = 2.4; c.setLineDash([4, 4]);
    grid(64, (x, y) => wrapped(x, y, (a, b) => {
      path(c, [[a,b+16],[a+64,b+16]]); path(c, [[a,b+48],[a+64,b+48]]);
      path(c, [[a+16,b],[a+16,b+64]]); path(c, [[a+48,b],[a+48,b+64]]);
      path(c, [[a+16,b+32],[a+32,b+16],[a+48,b+32],[a+32,b+48],[a+16,b+32]]);
    }));
  },
  Basketweave: (c: CanvasRenderingContext2D) => {
    grid(32, (x, y) => {
      c.globalAlpha = .35;
      c.fillRect(x, y, 31, 31);
      c.globalAlpha = .75;
      for (let i = 2; i < 31; i += 7) {
        if (((x + y) / 32) % 2) c.fillRect(x + i, y, 3, 31);
        else c.fillRect(x, y + i, 31, 3);
      }
    });
  },
} satisfies Record<string, Draw>;

export const PATTERN_GROUPS = [
  { label: 'Common', patterns: Object.keys(common) },
  { label: 'Specialty', patterns: Object.keys(uncommon) },
];
const tiles: Record<string, Draw> = { ...common, ...uncommon };
export const PATTERNS = Object.keys(tiles);

export function patternImage(name: string, ink: string, base: string) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE;
  const context = canvas.getContext('2d');
  if (!context) throw Error('Could not draw the repeat print.');
  context.fillStyle = base;
  context.fillRect(0, 0, TILE, TILE);
  context.fillStyle = context.strokeStyle = ink;
  if (Object.hasOwn(tiles, name)) tiles[name](context);
  return canvas.toDataURL('image/png');
}
