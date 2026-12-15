import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const COVER = hex("#1532c6");
const SPINE = hex("#0b1f8c");
const PAPER = hex("#ffffff");
const LINE = hex("#0e1116");
const PEN = hex("#c41d14");

function pixel(x, y, size, maskable) {
  const u = (x + 0.5) / size;
  const v = (y + 0.5) / size;
  const s = maskable ? 0.78 : 1;
  const cu = 0.5 + (u - 0.5) / s;
  const cv = 0.5 + (v - 0.5) / s;
  if (!maskable && u < 0.13) return SPINE;
  const label = { l: 0.25, r: 0.87, t: 0.33, b: 0.67 };
  const inLabel = cu >= label.l && cu <= label.r && cv >= label.t && cv <= label.b;
  if (!inLabel) return maskable && cu < 0.13 ? SPINE : COVER;
  const px = 1 / size / (1 / s);
  const edge = Math.min(cu - label.l, label.r - cu, cv - label.t, label.b - cv);
  if (edge < 0.022) return LINE;
  if (edge >= 0.034 && edge < 0.046) return LINE;
  const mid = (label.l + label.r) / 2;
  if (Math.abs(cv - 0.47) < 0.03 && Math.abs(cu - mid) < 0.2) return LINE;
  if (Math.abs(cv - 0.56) < 0.016 + px && Math.abs(cu - mid) < 0.13) return PEN;
  return PAPER;
}

function png(size, maskable) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x, y, size, maskable);
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return c ^ 0xffffffff;
}

mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/icon-192.png", png(192, false));
writeFileSync("public/icons/icon-512.png", png(512, false));
writeFileSync("public/icons/icon-maskable-512.png", png(512, true));
writeFileSync(
  "public/icons/icon.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" fill="#1532c6"/>
  <rect width="8.3" height="64" fill="#0b1f8c"/>
  <rect x="16" y="21" width="39.7" height="21.8" rx="2" fill="#fff" stroke="#0e1116" stroke-width="1.6"/>
  <rect x="18.4" y="23.4" width="34.9" height="17" rx="1" fill="none" stroke="#0e1116" stroke-width="0.8"/>
  <rect x="23" y="28.2" width="25.6" height="3.8" fill="#0e1116"/>
  <rect x="27.5" y="34.8" width="16.6" height="2" fill="#c41d14"/>
</svg>
`,
);
console.log("icons written to public/icons");
