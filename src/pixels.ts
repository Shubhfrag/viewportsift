import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { crc32, inflateSync } from 'node:zlib';
import { pngDimensions } from './artifacts.js';

export const imageLimits = { dimension: 4096, pixels: 4_194_304, bytes: 32 * 1024 * 1024 } as const;
export interface PixelImage { width: number; height: number; data: Buffer }
export interface PixelOptions { threshold: number; includeAA: boolean }
export interface Bounds { x: number; y: number; width: number; height: number }
export interface PixelMetrics { totalPixels: number; exactChangedPixels: number; thresholdedChangedPixels: number; changedPercent: number; bounds: Bounds | null }
export function validateDimensions(width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
      width > imageLimits.dimension || height > imageLimits.dimension || width * height > imageLimits.pixels) {
    throw new Error('PNG dimensions exceed supported limits.');
  }
}

// Capture schema 1 writes non-interlaced 8-bit RGB/RGBA. Reject other formats
// rather than silently rescaling precision or accepting animated input.
export function decodePng(bytes: Buffer): PixelImage {
  if (bytes.length > imageLimits.bytes || bytes.length < 33) throw new Error('PNG file size outside supported limits.');
  const { width, height } = pngDimensions(bytes);
  validateDimensions(width, height);
  if (bytes.readUInt32BE(8) !== 13 || bytes[24] !== 8 || ![2, 6].includes(bytes[25]) ||
      bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] !== 0) throw new Error('Only non-interlaced 8-bit RGB/RGBA PNG is supported.');
  // Bound the actual zlib stream as well as the advertised image dimensions.
  // PNGJS then independently checks CRC and decodes the validated stream.
  const idat: Buffer[] = [];
  let cursor = 8, chunks = 0, ended = false;
  let afterData=false, palette=false, transparency=false;
  while (cursor + 12 <= bytes.length) {
    const size = bytes.readUInt32BE(cursor);
    if (++chunks > 10000 || size > bytes.length - cursor - 12) throw new Error('Malformed PNG chunks.');
    const type = bytes.toString('latin1', cursor + 4, cursor + 8);
    const end=cursor+8+size;
    if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type) ||
        crc32(bytes.subarray(cursor+4,end))!==bytes.readUInt32BE(end))
      throw new Error('Invalid PNG chunk or CRC.');
    if ((type==='IHDR') !== (cursor===8) ||
        (/^[A-Z]/.test(type) && !['IHDR','PLTE','IDAT','IEND'].includes(type)) ||
        (type==='IDAT' && afterData)) throw new Error('Invalid PNG critical chunk order.');
    if (type==='PLTE') {
      if (palette || transparency || idat.length || !size || size%3 || size>768) throw new Error('Invalid PNG palette.');
      palette=true;
    }
    if (type==='tRNS') {
      if (transparency || idat.length || bytes[25]!==2 || size!==6) throw new Error('Invalid PNG transparency.');
      transparency=true;
    }
    if (idat.length && type!=='IDAT') afterData=true;
    if (['acTL','fcTL','fdAT'].includes(type)) throw new Error('Animated PNG is unsupported.');
    if (type === 'IDAT') idat.push(bytes.subarray(cursor + 8, cursor + 8 + size));
    cursor += size + 12;
    if (type === 'IEND') { if (size !== 0) throw new Error('Malformed PNG end.'); ended = true; break; }
  }
  if (!ended || cursor !== bytes.length || !idat.length) throw new Error('Malformed PNG stream.');
  const expected = height * (width * (bytes[25] === 6 ? 4 : 3) + 1);
  try {
    if (inflateSync(Buffer.concat(idat), { maxOutputLength: expected }).length !== expected) throw new Error();
    const decoded = PNG.sync.read(bytes, { checkCRC: true });
    if (decoded.width !== width || decoded.height !== height || decoded.data.length !== width * height * 4) throw new Error();
    return { width, height, data: decoded.data };
  } catch { throw new Error('Invalid PNG compressed data or checksum.'); }
}

export function encodePng(image: PixelImage): Buffer {
  const png = new PNG({width:image.width,height:image.height});
  png.data=image.data;
  return PNG.sync.write(png, { colorType: 6, inputColorType: 6, bitDepth: 8 });
}
function equalDimensions(a: PixelImage, b: PixelImage) {
  validateDimensions(a.width, a.height);
  if (a.width !== b.width || a.height !== b.height || a.data.length !== a.width * a.height * 4 || b.data.length !== a.data.length) {
    throw new Error('Incompatible image dimensions.');
  }
}
export function comparePixels(a: PixelImage, b: PixelImage, options: PixelOptions) {
  equalDimensions(a, b);
  if (!Number.isFinite(options.threshold) || options.threshold < 0 || options.threshold > 1 || typeof options.includeAA !== 'boolean') throw new Error('Invalid pixel options.');
  const { width, height } = a, totalPixels = width * height;
  const mask = Buffer.alloc(totalPixels * 4);
  // Pixelmatch 7.1 diffMask leaves non-counted pixels transparent, including excluded AA.
  const thresholdedChangedPixels = pixelmatch(a.data, b.data, mask, width, height, { ...options, diffMask: true });
  let exactChangedPixels = 0, counted = 0, minX = width, minY = height, maxX = -1, maxY = -1;
  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    if (a.data.readUInt32LE(p) !== b.data.readUInt32LE(p)) exactChangedPixels++;
    if (mask[p + 3] !== 0) {
      counted++;
      const x = i % width, y = Math.floor(i / width);
      minX = Math.min(minX,x); minY = Math.min(minY,y); maxX = Math.max(maxX,x); maxY = Math.max(maxY,y);
    }
  }
  if (counted !== thresholdedChangedPixels) throw new Error('Pixelmatch mask/count disagreement.');
  const metrics: PixelMetrics = { totalPixels, exactChangedPixels, thresholdedChangedPixels,
    changedPercent: 100 * thresholdedChangedPixels / totalPixels,
    bounds: counted ? { x:minX,y:minY,width:maxX-minX+1,height:maxY-minY+1 } : null };
  return { metrics, mask: { width, height, data: mask } };
}

export function diffImage(original: PixelImage, mask: PixelImage): PixelImage {
  equalDimensions(original, mask);
  const data = Buffer.alloc(original.data.length);
  for (let p=0; p<data.length; p+=4) {
    if (mask.data[p+3]) { data[p]=255; data[p+1]=0; data[p+2]=0; }
    else {
      const alpha=original.data[p+3]/255;
      const gray=Math.round(255-0.25*alpha*(255-(original.data[p]*0.299+original.data[p+1]*0.587+original.data[p+2]*0.114)));
      data[p]=data[p+1]=data[p+2]=gray;
    }
    data[p+3]=255;
  }
  return { width:original.width,height:original.height,data };
}

export function analyzeStability(a1: PixelImage,a2: PixelImage,b1: PixelImage,b2: PixelImage,options: PixelOptions) {
  const baseline=comparePixels(a1,a2,options), candidate=comparePixels(b1,b2,options);
  const first=comparePixels(a1,b1,options), repeat=comparePixels(a2,b2,options);
  const data=Buffer.alloc(a1.data.length);
  let variation=0,crossUnion=0,overlap=0,outside=0,consistent=0,onePairOutside=0;
  for(let p=0;p<data.length;p+=4) {
    const v=Boolean(baseline.mask.data[p+3]||candidate.mask.data[p+3]);
    const x=Boolean(first.mask.data[p+3]),y=Boolean(repeat.mask.data[p+3]),c=x||y;
    if(v)variation++;
    if(c)crossUnion++;
    let color: number[] | undefined;
    if(v&&c){overlap++;color=[245,158,11];}
    else if(v)color=[59,130,246];
    else if(c){outside++;if(x&&y){consistent++;color=[220,38,38];}else{onePairOutside++;color=[168,85,247];}}
    if(color){data[p]=color[0];data[p+1]=color[1];data[p+2]=color[2];data[p+3]=255;}
  }
  return { baseline,candidate,first,repeat,classification:{variationPixels:variation,crossUnionPixels:crossUnion,
    overlapPixels:overlap,outsideVariationPixels:outside,consistentOutsideVariationPixels:consistent,onePairOutsideVariationPixels:onePairOutside},
    mask:{width:a1.width,height:a1.height,data} };
}
