// Regenerates every app icon from assets/brand/*.svg (`pnpm icons`), with sharp or else the rsvg-convert CLI.

import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync, inflateSync } from "node:zlib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const brand = (file) => path.join(root, "assets/brand", file);

// Full-bleed and opaque, as iOS and Android apply their own masks. mark.svg's glyph must stay inside the maskable safe
// circle (r = 40%).
const pngTargets = [
  { src: "mark.svg", size: 180, out: "app/apple-icon.png" },
  { src: "mark.svg", size: 192, out: "public/icons/icon-192.png" },
  { src: "mark.svg", size: 512, out: "public/icons/icon-512.png" },
  { src: "mark.svg", size: 512, out: "public/icons/icon-maskable-512.png" },
];
// favicon.svg's edges land on whole pixels at these sizes.
const faviconSizes = [16, 32, 48];

const sharp = await import("sharp").then(
  (m) => m.default,
  (error) => {
    if (error.code !== "ERR_MODULE_NOT_FOUND")
      console.warn(`sharp failed to load, using rsvg-convert: ${error.message}`);
    return null;
  },
);

async function render(src, size) {
  const svgPath = brand(src);
  if (sharp) {
    const svg = await readFile(svgPath);
    const viewBoxWidth = Number(/viewBox="[\d.-]+ [\d.-]+ ([\d.]+)/.exec(svg.toString())[1]);
    // Rasterise at the target size, so pixel-aligned edges stay sharp.
    return sharp(svg, { density: (72 * size) / viewBoxWidth })
      .resize(size, size)
      .png()
      .toBuffer();
  }
  try {
    return execFileSync("rsvg-convert", ["--width", String(size), "--height", String(size), svgPath]);
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("Needs sharp or rsvg-convert (brew install librsvg).");
    throw error;
  }
}

/** Re-encodes a PNG without an alpha channel. Throws if any pixel isn't opaque. */
function toOpaqueRgb(png, label) {
  let pos = 8;
  let width, height, channels;
  const idat = [];
  while (pos < png.length) {
    const length = png.readUInt32BE(pos);
    const type = png.toString("latin1", pos + 4, pos + 8);
    const body = png.subarray(pos + 8, pos + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      channels = { 2: 3, 6: 4 }[body[9]];
      if (body[8] !== 8 || !channels || body[12] !== 0)
        throw new Error(`${label}: expected 8-bit RGB(A), not interlaced`);
    } else if (type === "IDAT") idat.push(body);
    pos += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c;
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c;
      const predictor = [0, a, b, (a + b) >> 1, paeth][filter];
      pixels[y * stride + x] = (line[x] + predictor) & 255;
    }
  }
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let i = 0, o = 0; i < pixels.length; i += channels) {
    if (i % stride === 0) rows[o++] = 0; // filter: none
    if (channels === 4 && pixels[i + 3] !== 255) throw new Error(`${label}: has transparent pixels`);
    rows[o++] = pixels[i];
    rows[o++] = pixels[i + 1];
    rows[o++] = pixels[i + 2];
  }
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "latin1");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit truecolour, no alpha
  return Buffer.concat([
    png.subarray(0, 8),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** An ICO file with PNG entries, which every current browser reads. */
function ico(entries) {
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(size % 256, at); // 0 means 256
    header.writeUInt8(size % 256, at + 1);
    header.writeUInt16LE(1, at + 4); // colour planes
    header.writeUInt16LE(32, at + 6); // bits per pixel
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...entries.map((entry) => entry.png)]);
}

await mkdir(path.join(root, "public/icons"), { recursive: true });

for (const { src, size, out } of pngTargets) {
  await writeFile(path.join(root, out), toOpaqueRgb(await render(src, size), out));
  console.log(`${out}  ${size}x${size}  from ${src}`);
}

const favicons = [];
for (const size of faviconSizes) favicons.push({ size, png: await render("favicon.svg", size) });
await writeFile(path.join(root, "app/favicon.ico"), ico(favicons));
console.log(`app/favicon.ico  ${faviconSizes.join(", ")} px  from favicon.svg`);

await copyFile(brand("favicon.svg"), path.join(root, "app/icon.svg"));
console.log("app/icon.svg  copy of favicon.svg");

console.log(`Rendered with ${sharp ? "sharp" : "rsvg-convert"}.`);
