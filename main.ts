// World's Worst Guard Dog: The Snack Heist
// One wordless cartoon frame, drawn from scratch with signed-distance shapes.
// A huge, dopey guard dog proudly pours a whole cookie jar into a tiny
// raccoon's loot sack on the kitchen counter at night.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const W = 1024, H = 1024, SS = 2, SW = W * SS, SH = H * SS;
const buf = new Uint8ClampedArray(SW * SH * 4);

type Col = [number, number, number, number];
const C = (hex: string, a = 1): Col => [
  parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16), a,
];
const INK = C("#2b1d16");

interface Shape {
  x0: number; y0: number; x1: number; y1: number;
  d: (x: number, y: number) => number;
  fill: Col; stroke?: Col; sw: number;
}
const shapes: Shape[] = [];
function add(s: Shape) { shapes.push(s); }

function ell(cx: number, cy: number, rx: number, ry: number, fill: Col,
             rot = 0, stroke: Col | undefined = INK, sw = 5) {
  const r = Math.max(rx, ry) + sw + 4, cos = Math.cos(-rot), sin = Math.sin(-rot);
  add({
    x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r, fill, stroke, sw,
    d: (x, y) => {
      const dx = x - cx, dy = y - cy;
      const u = (dx * cos - dy * sin) / rx, v = (dx * sin + dy * cos) / ry;
      return (Math.hypot(u, v) - 1) * Math.min(rx, ry);
    },
  });
}
const circ = (cx: number, cy: number, r: number, fill: Col,
              stroke: Col | undefined = INK, sw = 5) => ell(cx, cy, r, r, fill, 0, stroke, sw);

function rrect(cx: number, cy: number, w: number, h: number, rad: number, fill: Col,
               rot = 0, stroke: Col | undefined = INK, sw = 5) {
  const r = Math.hypot(w, h) / 2 + sw + 4, cos = Math.cos(-rot), sin = Math.sin(-rot);
  add({
    x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r, fill, stroke, sw,
    d: (x, y) => {
      const dx = x - cx, dy = y - cy;
      const u = Math.abs(dx * cos - dy * sin) - (w / 2 - rad);
      const v = Math.abs(dx * sin + dy * cos) - (h / 2 - rad);
      return Math.hypot(Math.max(u, 0), Math.max(v, 0)) +
        Math.min(Math.max(u, v), 0) - rad;
    },
  });
}

function segDist(x: number, y: number, ax: number, ay: number, bx: number, by: number) {
  const vx = bx - ax, vy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(x - (ax + vx * t), y - (ay + vy * t));
}
function capsule(ax: number, ay: number, bx: number, by: number, w: number, fill: Col,
                 stroke: Col | undefined = INK, sw = 5) {
  const r = w / 2 + sw + 4;
  add({
    x0: Math.min(ax, bx) - r, y0: Math.min(ay, by) - r,
    x1: Math.max(ax, bx) + r, y1: Math.max(ay, by) + r, fill, stroke, sw,
    d: (x, y) => segDist(x, y, ax, ay, bx, by) - w / 2,
  });
}
// A thick stroked polyline (smiles, wag arcs, tails, motion lines).
function strokePath(pts: [number, number][], w: number, col: Col) {
  for (let i = 0; i + 1 < pts.length; i++)
    capsule(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, col, undefined, 0);
}
function arcPts(cx: number, cy: number, rx: number, ry: number,
                a0: number, a1: number, n = 24): [number, number][] {
  const p: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * (i / n);
    p.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return p;
}

function poly(pts: [number, number][], fill: Col, stroke: Col | undefined = INK, sw = 5) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), pad = sw + 4;
  add({
    x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad,
    x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad, fill, stroke, sw,
    d: (x, y) => {
      let inside = false, best = 1e9;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [ax, ay] = pts[j], [bx, by] = pts[i];
        best = Math.min(best, segDist(x, y, ax, ay, bx, by));
        if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
          inside = !inside;
      }
      return inside ? -best : best;
    },
  });
}
// Smooth closed blob through control points (Catmull-Rom sampling).
function blob(pts: [number, number][], fill: Col, stroke: Col | undefined = INK, sw = 5) {
  const out: [number, number][] = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let k = 0; k < 8; k++) {
      const t = k / 8, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(m => 0.5 * ((2 * p1[m]) + (-p0[m] + p2[m]) * t +
        (2 * p0[m] - 5 * p1[m] + 4 * p2[m] - p3[m]) * t2 +
        (-p0[m] + 3 * p1[m] - 3 * p2[m] + p3[m]) * t3)) as [number, number]);
    }
  }
  poly(out, fill, stroke, sw);
}
function star(cx: number, cy: number, r: number, fill: Col, rot = -Math.PI / 2) {
  const p: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const a = rot + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
    p.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
  }
  poly(p, fill, INK, 3.5);
}
function heart(cx: number, cy: number, s: number, fill: Col) {
  circ(cx - s * 0.42, cy - s * 0.25, s * 0.48, fill, undefined, 0);
  circ(cx + s * 0.42, cy - s * 0.25, s * 0.48, fill, undefined, 0);
  poly([[cx - s * 0.85, cy - s * 0.05], [cx + s * 0.85, cy - s * 0.05],
        [cx, cy + s]], fill, undefined, 0);
}
function cookie(cx: number, cy: number, r: number, rot = 0) {
  circ(cx, cy, r, C("#d99a4e"), INK, 4);
  const chips: [number, number][] = [[-0.4, -0.3], [0.35, -0.45], [0.05, 0.1],
                                     [-0.45, 0.4], [0.5, 0.35], [0.15, -0.05]];
  for (const [u, v] of chips) {
    const x = cx + (u * Math.cos(rot) - v * Math.sin(rot)) * r;
    const y = cy + (u * Math.sin(rot) + v * Math.cos(rot)) * r;
    circ(x, y, r * 0.16, C("#5a3418"), undefined, 0);
  }
}

// ---------- palette ----------
const WALL = C("#17424e"), WALL2 = C("#1d5261"), CAB = C("#2a6b74"),
  CABD = C("#1f525c"), WOOD = C("#b06a35"), WOODD = C("#8a4f24"),
  CREAM = C("#ffe8c2"), GOLD = C("#f2a93b"), GOLDL = C("#ffc95e"),
  BROWN = C("#9c5a24"), NAVY = C("#27406e"), RED = C("#d93a3a"),
  PINK = C("#ff8fa3"), GREY = C("#8d99a6"), GREYD = C("#5d6a76"),
  WHITE = C("#fff7ea"), GLASS = C("#bfe8f2", 0.55);

// ---------- kitchen at night ----------
rrect(512, 512, 1100, 1100, 1, WALL, 0, undefined, 0);
ell(540, 430, 560, 430, C("#ffdf9e", 0.16), 0, undefined, 0);      // lamp glow
for (let i = 0; i < 6; i++)                                          // wall tiles
  strokePath([[0, 90 + i * 92], [1024, 90 + i * 92]], 3, C("#ffffff", 0.05));
for (let i = 0; i < 8; i++)
  strokePath([[64 + i * 128, 0], [64 + i * 128, 700]], 3, C("#ffffff", 0.04));

// window with moon (top-left): the intruder came in this way
rrect(150, 168, 236, 268, 18, C("#0d2c46"), 0, C("#e8d9b8"), 10);
circ(205, 105, 38, C("#ffeeb0"), undefined, 0);
circ(188, 96, 34, C("#0d2c46"), undefined, 0);
for (const [x, y, r] of [[88, 80, 5], [120, 150, 4], [230, 190, 5], [80, 230, 4], [180, 255, 4]] as const)
  star(x, y, r * 2.2, C("#fff3b0"));
strokePath([[150, 34], [150, 302]], 8, C("#e8d9b8"));
strokePath([[32, 168], [268, 168]], 8, C("#e8d9b8"));
// tiny paw prints trailing from the window across the wall
for (const [x, y, a] of [[300, 330, 0.5], [352, 386, 0.9], [300, 448, 0.4]] as const) {
  ell(x, y, 13, 16, C("#ffffff", 0.28), a, undefined, 0);
  for (const o of [-16, 0, 16])
    circ(x + o * Math.cos(a) - 18 * Math.sin(a), y + o * Math.sin(a) - 18 * Math.cos(a),
         6, C("#ffffff", 0.28), undefined, 0);
}

// upper cabinets (right), one door swung open and empty
rrect(800, 150, 420, 230, 14, CAB, 0, INK, 6);
rrect(712, 150, 170, 196, 10, CABD, 0, INK, 5);
rrect(888, 150, 170, 196, 10, C("#12333c"), 0, INK, 5);            // empty shelf
strokePath([[806, 150], [974, 150]], 6, C("#0d2830"));
poly([[976, 56], [1024, 96], [1024, 300], [976, 252]], CAB, INK, 6); // open door
circ(700, 150, 8, GOLDL); circ(820, 150, 8, GOLDL);

// hanging lamp
strokePath([[512, 0], [512, 58]], 7, INK);
poly([[452, 118], [572, 118], [540, 56], [484, 56]], C("#e4572e"), INK, 6);
ell(512, 122, 58, 14, C("#ffd97a"), 0, INK, 4);
poly([[462, 130], [562, 130], [760, 700], [300, 700]], C("#ffe9a8", 0.10), undefined, 0);

// counter + lower cabinets
rrect(512, 738, 1080, 52, 10, WOOD, 0, INK, 6);
rrect(512, 722, 1080, 20, 8, C("#cf8a4a"), 0, undefined, 0);
rrect(512, 888, 1080, 260, 4, CABD, 0, INK, 6);
for (const x of [150, 400, 650, 880]) {
  rrect(x, 868, 210, 190, 12, CAB, 0, INK, 5);
  capsule(x - 42, 800, x + 42, 800, 11, GOLDL);
}
rrect(512, 1006, 1080, 60, 4, C("#6e4525"), 0, undefined, 0);       // floor

// snacks already raided, lined up on the counter (left of the raccoon)
function cupcake(x: number, y: number) {
  poly([[x - 30, y], [x + 30, y], [x + 20, y + 42], [x - 20, y + 42]], C("#e4572e"), INK, 4);
  ell(x, y - 8, 34, 24, PINK); circ(x, y - 36, 11, RED);
}
function donut(x: number, y: number) {
  circ(x, y, 32, C("#e0a458")); circ(x, y, 30, PINK, undefined, 0);
  circ(x, y, 11, WOOD);
  for (const [u, v, col] of [[-16, -12, "#fff"], [14, -16, "#7be0d3"], [18, 12, "#ffe066"], [-14, 14, "#b388ff"]] as const)
    capsule(x + u - 6, y + v, x + u + 6, y + v - 4, 5, C(col), undefined, 0);
}
cupcake(66, 664); donut(186, 684);
poly([[520, 712], [584, 712], [570, 646], [534, 646]], C("#ffd23f"), INK, 4); // chip bag
strokePath([[532, 676], [546, 660], [560, 676], [572, 660]], 6, RED);

// ---------- the dog: huge, proud, utterly clueless ----------
// wagging tail, curved up behind him with motion arcs
// (ink underlay first so the segments share one clean outline)
capsule(268, 812, 182, 768, 62, INK, undefined, 0);
capsule(182, 768, 128, 676, 56, INK, undefined, 0);
capsule(128, 676, 142, 592, 50, INK, undefined, 0);
capsule(268, 812, 182, 768, 50, GOLD, undefined, 0);
capsule(182, 768, 128, 676, 44, GOLD, undefined, 0);
capsule(128, 676, 142, 592, 38, GOLD, undefined, 0);
circ(146, 578, 31, INK, undefined, 0);
circ(146, 578, 26, CREAM, undefined, 0);
strokePath(arcPts(196, 640, 92, 92, 3.4, 4.35), 7, C("#ffffff", 0.8));
strokePath(arcPts(196, 640, 128, 128, 3.55, 4.25), 7, C("#ffffff", 0.5));

// hind legs: one foot planted, the other kicked up in a happy dance
capsule(452, 830, 492, 962, 96, GOLD);
capsule(308, 826, 256, 888, 92, GOLD);
ell(508, 972, 72, 34, GOLDL);
ell(246, 902, 68, 32, GOLDL, -0.38);
for (const o of [-34, 0, 34])
  strokePath([[508 + o, 946], [508 + o, 972]], 6, INK);
for (const o of [-30, 2, 34])
  strokePath([[246 + o, 878 + Math.abs(o) * 0.3], [238 + o, 904 + Math.abs(o) * 0.3]], 6, INK);
strokePath(arcPts(252, 946, 74, 26, 0.4, 2.2), 6, C("#ffffff", 0.65));
// front legs stretched up to the jar (drawn before the body so the
// shoulders tuck behind it; the paws themselves are drawn over the jar)
capsule(462, 596, 612, 438, 66, GOLD);
capsule(368, 612, 548, 402, 62, GOLD);
// body: a proud upright barrel
blob([[250, 560], [300, 452], [452, 452], [512, 580], [498, 800],
      [430, 918], [318, 918], [248, 796]], GOLD);
ell(378, 716, 108, 168, CREAM, 0, undefined, 0);                    // belly

// head
ell(212, 372, 62, 128, BROWN, 0.35);                                // floppy ears
ell(548, 352, 58, 118, BROWN, -0.55);
ell(222, 386, 34, 92, C("#c47b3a"), 0.35, undefined, 0);
circ(380, 368, 168, GOLD);
ell(380, 300, 150, 96, GOLDL, 0, undefined, 0);                     // forehead light
// guard cap, tilted at a jaunty, useless angle
blob([[262, 268], [300, 168], [452, 150], [512, 238], [470, 282], [310, 292]], NAVY);
ell(500, 268, 86, 26, NAVY, 0.28);
star(392, 216, 30, GOLDL);
capsule(272, 282, 492, 252, 20, C("#1b2f52"), undefined, 0);
// eyes: blissfully cross-eyed, looking up at his new best friend
ell(318, 356, 40, 48, WHITE); ell(448, 346, 40, 48, WHITE);
circ(338, 338, 17, INK, undefined, 0); circ(428, 330, 17, INK, undefined, 0);
circ(344, 331, 6, WHITE, undefined, 0); circ(434, 323, 6, WHITE, undefined, 0);
strokePath(arcPts(318, 318, 46, 30, Math.PI * 1.08, Math.PI * 1.85), 11, BROWN);
strokePath(arcPts(448, 308, 46, 30, Math.PI * 1.15, Math.PI * 1.92), 11, BROWN);
// muzzle, nose, enormous grin, tongue lolling
ell(392, 452, 104, 78, CREAM);
ell(398, 412, 42, 30, C("#33231c"));
ell(384, 402, 14, 9, C("#ffffff", 0.8), -0.4, undefined, 0);
blob([[318, 452], [392, 500], [470, 448], [452, 522], [392, 548], [336, 520]], C("#7c2d2d"));
rrect(356, 478, 34, 30, 8, WHITE, 0.1, INK, 4);                     // goofy teeth
rrect(398, 482, 34, 30, 8, WHITE, -0.06, INK, 4);
blob([[396, 510], [436, 510], [442, 562], [414, 584], [390, 556]], PINK);
strokePath([[415, 524], [416, 562]], 6, C("#e56b84"));
ell(272, 448, 34, 22, C("#ff9d76", 0.75), 0, undefined, 0);         // blush
ell(512, 432, 32, 20, C("#ff9d76", 0.75), 0, undefined, 0);
// spiked guard collar curving under his chin + tag
strokePath(arcPts(384, 438, 148, 126, 0.32, Math.PI - 0.32), 40, INK);
strokePath(arcPts(384, 438, 148, 126, 0.32, Math.PI - 0.32), 30, RED);
for (let i = 0; i < 5; i++) {
  const a = 0.65 + i * 0.46;
  const x = 384 + 150 * Math.cos(a), y = 438 + 130 * Math.sin(a);
  poly([[x - 13, y], [x + 13, y], [x, y + 30]], C("#cfd8e3"), INK, 4);
}
circ(384, 592, 21, GOLDL); star(384, 592, 12, RED);

// ---------- the cookie jar, tipped right over ----------
const JAR = { x: 622, y: 292, rot: -0.72 };                          // mouth toward sack
rrect(JAR.x, JAR.y, 196, 252, 42, GLASS, JAR.rot, INK, 6);
// cookies still inside, sliding toward the mouth
for (const [u, v, r] of [[-52, 66, 34], [8, 84, 38], [54, 40, 32], [-30, 8, 36],
                         [34, -16, 30], [-58, -34, 28]] as const) {
  const x = JAR.x + u * Math.cos(JAR.rot) - v * Math.sin(JAR.rot);
  const y = JAR.y + u * Math.sin(JAR.rot) + v * Math.cos(JAR.rot);
  cookie(x, y, r, u);
}
rrect(JAR.x, JAR.y, 196, 252, 42, C("#ffffff", 0.10), JAR.rot, undefined, 0);
capsule(548, 214, 636, 286, 16, C("#ffffff", 0.65), undefined, 0); // glass shine
// jar rim + lid tossed on the counter
const mx = JAR.x - 126 * Math.sin(JAR.rot), my = JAR.y + 126 * Math.cos(JAR.rot);
ell(mx, my, 96, 30, C("#8fd0e8", 0.85), JAR.rot, INK, 6);
ell(mx, my, 74, 19, C("#5d3418", 0.9), JAR.rot, undefined, 0);
ell(612, 700, 52, 18, RED); circ(612, 686, 14, GOLDL);
// paws gripping the jar, toes wrapped over the glass
ell(620, 428, 46, 38, GOLDL, -0.4); ell(552, 388, 44, 36, GOLDL, -0.4);
for (const [x, y] of [[640, 404], [652, 428], [640, 450], [574, 364], [584, 388]] as const)
  strokePath([[x - 14, y - 8], [x + 6, y + 10]], 6, INK);

// cookie waterfall pouring into the sack
const stream: [number, number, number][] = [
  [742, 372, 30], [776, 424, 34], [742, 470, 28], [792, 486, 36],
  [756, 536, 30], [806, 548, 28], [778, 592, 32], [724, 574, 24],
];
for (const [x, y, r] of stream) cookie(x, y, r, x * 0.7);
for (const [x, y] of [[706, 420], [828, 440], [712, 520], [842, 590]] as const)
  star(x, y, 17, C("#ffe066"));
heart(548, 150, 20, PINK); heart(596, 112, 15, C("#ffb3c1"));

// ---------- the raccoon: tiny, smug, cheeks stuffed ----------
capsule(936, 664, 986, 540, 74, GREY);                              // striped tail
for (const [x, y] of [[962, 610], [976, 562], [986, 522]] as const)
  capsule(x - 30, y + 12, x + 30, y - 12, 26, GREYD, undefined, 0);
ell(872, 612, 86, 104, GREY, -0.15);                                // body
ell(858, 640, 54, 72, C("#d7dee6"), -0.15, undefined, 0);           // belly
ell(820, 708, 44, 20, GREYD); ell(922, 708, 44, 20, GREYD);         // feet
capsule(812, 586, 748, 618, 40, GREY);                              // arms to sack
capsule(906, 576, 826, 606, 40, GREY);
// loot sack, bulging, held wide open under the cookie fall
blob([[700, 606], [796, 588], [852, 652], [838, 736], [748, 756], [688, 700]],
     C("#7a9e43"));
ell(768, 604, 66, 24, C("#5d7d31"));
cookie(736, 598, 26, 1); cookie(790, 594, 24, 2); cookie(764, 578, 22, 3);
strokePath(arcPts(768, 676, 52, 44, 0.3, 2.4), 7, C("#5d7d31"));
rrect(724, 692, 52, 44, 8, C("#e0a458"), 0.18, INK, 4);
strokePath([[704, 678], [744, 706]], 4, C("#8a5a24"));
strokePath([[744, 678], [704, 706]], 4, C("#8a5a24"));
circ(748, 622, 17, GREYD); circ(824, 610, 17, GREYD);               // paws on sack
// head with burglar mask and stuffed cheeks
poly([[796, 420], [812, 356], [856, 404]], GREY, INK, 5);           // ears
poly([[896, 404], [936, 352], [950, 424]], GREY, INK, 5);
poly([[812, 404], [820, 378], [840, 402]], PINK, undefined, 0);
poly([[910, 400], [930, 376], [936, 408]], PINK, undefined, 0);
circ(872, 462, 84, GREY);
ell(800, 506, 42, 38, C("#d7dee6"), 0, undefined, 0);               // stuffed cheeks
ell(944, 500, 42, 38, C("#d7dee6"), 0, undefined, 0);
blob([[788, 430], [872, 404], [958, 428], [950, 478], [872, 492], [796, 478]], C("#33404c"));
ell(838, 446, 21, 25, WHITE, 0, undefined, 0);                      // one delighted eye
circ(832, 438, 10, INK, undefined, 0);
circ(836, 433, 4, WHITE, undefined, 0);
strokePath(arcPts(908, 440, 20, 15, 0.25, Math.PI - 0.25), 9, WHITE); // smug wink
strokePath(arcPts(838, 420, 24, 14, Math.PI * 1.1, Math.PI * 1.9), 8, GREYD);
strokePath(arcPts(908, 420, 24, 14, Math.PI * 1.1, Math.PI * 1.9), 8, GREYD);
ell(872, 500, 44, 34, WHITE, 0, undefined, 0);                      // muzzle
ell(872, 486, 17, 12, C("#33231c"), 0, undefined, 0);
strokePath(arcPts(872, 500, 30, 22, 0.25, Math.PI - 0.9), 8, INK); // smug grin
cookie(922, 522, 24, 0.6);                                          // one for the road
cookie(872, 366, 25, 1.2);                                          // one balanced on top
// crumbs everywhere: the evidence
for (const [x, y, r] of [[668, 706, 8], [700, 716, 6], [876, 716, 7], [560, 712, 6],
                         [452, 716, 7], [940, 712, 6]] as const)
  circ(x, y, r, C("#d99a4e"), undefined, 0);
// his ignored guard bowl on the floor
poly([[96, 930], [216, 930], [192, 976], [120, 976]], RED, INK, 5);
ell(156, 930, 60, 14, C("#a12b2b"));
capsule(132, 918, 186, 902, 17, WHITE); circ(128, 922, 14, WHITE); circ(190, 898, 14, WHITE);

// ---------- rasterise ----------
for (const s of shapes) {
  const x0 = Math.max(0, Math.floor(s.x0 * SS)), x1 = Math.min(SW - 1, Math.ceil(s.x1 * SS));
  const y0 = Math.max(0, Math.floor(s.y0 * SS)), y1 = Math.min(SH - 1, Math.ceil(s.y1 * SS));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const d = s.d((px + 0.5) / SS, (py + 0.5) / SS);
      let col: Col | undefined;
      if (s.stroke && Math.abs(d) <= s.sw / 2) col = s.stroke;
      else if (d < 0) col = s.fill;
      if (!col || col[3] <= 0) continue;
      const i = (py * SW + px) * 4, a = col[3];
      buf[i] = col[0] * a + buf[i] * (1 - a);
      buf[i + 1] = col[1] * a + buf[i + 1] * (1 - a);
      buf[i + 2] = col[2] * a + buf[i + 2] * (1 - a);
      buf[i + 3] = 255;
    }
  }
}
// downsample 2x for anti-aliasing
const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 4)] = 0;
  for (let x = 0; x < W; x++) {
    const o = y * (1 + W * 4) + 1 + x * 4;
    for (let ch = 0; ch < 3; ch++) {
      let sum = 0;
      for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++)
        sum += buf[((y * SS + dy) * SW + x * SS + dx) * 4 + ch];
      raw[o + ch] = Math.round(sum / (SS * SS));
    }
    raw[o + 3] = 255;
  }
}
// minimal PNG encoder
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  let crc = -1;
  for (const b of body) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
  const tail = Buffer.alloc(4); tail.writeUInt32BE((crc ^ -1) >>> 0);
  return Buffer.concat([len, body, tail]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const out = process.argv[2] ?? "/output/entry.png";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
console.log(`wrote ${out} ${png.length} bytes`);
