import jsQR from 'jsqr';

/**
 * QRIS dinamis dari QRIS statis merchant.
 *
 * Payload QRIS adalah EMVCo TLV: tiap field = tag 2 digit + panjang 2 digit
 * + nilai. Membuat versi dinamis berarti mengubah Point of Initiation
 * Method (tag 01) dari "11" menjadi "12", menyisipkan Transaction Amount
 * (tag 54) berisi total order, lalu menghitung ulang CRC16-CCITT (tag 63).
 * Field lain, termasuk akun merchant dan nama toko, dipertahankan apa adanya.
 */

export interface QrisInfo {
  merchantName: string;
  /** true bila payload aslinya sudah dinamis (tag 01 = "12"). */
  alreadyDynamic: boolean;
}

interface TlvField {
  tag: string;
  value: string;
}

function parseTlv(payload: string): TlvField[] | null {
  const fields: TlvField[] = [];
  let i = 0;
  while (i < payload.length) {
    if (i + 4 > payload.length) return null;
    const tag = payload.slice(i, i + 2);
    const lenText = payload.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenText)) return null;
    const len = Number(lenText);
    const value = payload.slice(i + 4, i + 4 + len);
    if (value.length !== len) return null;
    fields.push({ tag, value });
    i += 4 + len;
  }
  return fields.length > 0 ? fields : null;
}

function field(fields: TlvField[], tag: string): string | undefined {
  return fields.find((f) => f.tag === tag)?.value;
}

function serialize(fields: TlvField[]): string {
  return fields
    .map((f) => `${f.tag}${String(f.value.length).padStart(2, '0')}${f.value}`)
    .join('');
}

/** CRC16-CCITT (poly 0x1021, init 0xFFFF) seperti dipakai EMVCo/QRIS. */
export function crc16Ccitt(text: string): string {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Memastikan payload benar-benar QRIS merchant: format EMVCo, ada akun
 * merchant QRIS, mata uang rupiah (tag 53 = 360), dan CRC cocok. QR profil
 * pribadi atau QR lain ditolak supaya aplikasi memakai fallback gambar asli.
 *
 * Akun merchant (Merchant Account Information) menempati tag 26–51. Pada
 * QRIS terbitan acquirer, tag 26 berisi akun acquirer (subtag 00 berupa
 * domain acquirer, mis. "ID.<acquirer>.WWW") dan akun QRIS-nya sendiri
 * ("ID.CO.QRIS.WWW") berada di tag 51; penerbit lain bisa menaruh akun
 * QRIS langsung di tag 26. Karena itu semua tag 26–51 diperiksa, bukan
 * hanya tag 26.
 */
export function validateQrisPayload(payload: string): QrisInfo | null {
  if (!payload || payload.length < 20) return null;
  const fields = parseTlv(payload.trim());
  if (!fields) return null;
  if (field(fields, '00') !== '01') return null;

  const initiation = field(fields, '01');
  if (initiation !== '11' && initiation !== '12') return null;

  const hasQrisAccount = fields.some((f) => {
    const tagNumber = Number(f.tag);
    if (tagNumber < 26 || tagNumber > 51) return false;
    const sub = parseTlv(f.value);
    return sub !== null && field(sub, '00') === 'ID.CO.QRIS.WWW';
  });
  if (!hasQrisAccount) return null;

  if (field(fields, '53') !== '360') return null;

  const crcField = fields[fields.length - 1];
  if (!crcField || crcField.tag !== '63' || crcField.value.length !== 4) return null;
  const withoutCrcValue = payload.trim().slice(0, -4);
  if (crc16Ccitt(withoutCrcValue) !== crcField.value.toUpperCase()) return null;

  return {
    merchantName: field(fields, '59') ?? '',
    alreadyDynamic: initiation === '12',
  };
}

/**
 * Membuat payload QRIS dinamis dengan nominal total order (rupiah bulat).
 * Mengembalikan null bila payload asal bukan QRIS valid atau nominal tidak
 * masuk akal, supaya pemanggil memakai fallback gambar QR asli.
 */
export function makeDynamicQrisPayload(payload: string, amount: number): string | null {
  if (!validateQrisPayload(payload)) return null;
  const nominal = Math.round(amount);
  if (!Number.isFinite(nominal) || nominal <= 0) return null;
  const amountText = String(nominal);
  if (amountText.length > 13) return null;

  const fields = parseTlv(payload.trim());
  if (!fields) return null;

  const out: TlvField[] = [];
  let amountInserted = false;
  for (const f of fields) {
    if (f.tag === '63') continue; // CRC dihitung ulang di akhir
    if (f.tag === '54') {
      out.push({ tag: '54', value: amountText });
      amountInserted = true;
      continue;
    }
    // Sisipkan tag 54 pada urutan tag yang benar (sebelum 55 dan seterusnya).
    if (!amountInserted && Number(f.tag) > 54) {
      out.push({ tag: '54', value: amountText });
      amountInserted = true;
    }
    out.push(f.tag === '01' ? { tag: '01', value: '12' } : f);
  }
  if (!amountInserted) out.push({ tag: '54', value: amountText });

  const body = `${serialize(out)}6304`;
  return body + crc16Ccitt(body);
}

interface DecodeAttempt {
  /** Wilayah sumber yang diambil, dalam piksel gambar asli. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Sisi terpanjang hasil gambar yang dipindai jsQR. */
  maxPx: number;
  rotate?: 90 | 270;
  threshold?: boolean;
  upscale?: boolean;
}

/** Menggambar satu percobaan ke canvas lalu memindainya dengan jsQR. */
function scanAttempt(img: HTMLImageElement, attempt: DecodeAttempt): string | null {
  const fit = attempt.maxPx / Math.max(attempt.sw, attempt.sh);
  const scale = attempt.upscale ? fit : Math.min(1, fit);
  const drawW = Math.max(1, Math.round(attempt.sw * scale));
  const drawH = Math.max(1, Math.round(attempt.sh * scale));
  const rotated = attempt.rotate !== undefined;
  const canvas = document.createElement('canvas');
  canvas.width = rotated ? drawH : drawW;
  canvas.height = rotated ? drawW : drawH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (attempt.rotate === 90) {
    ctx.translate(canvas.width, 0);
    ctx.rotate(Math.PI / 2);
  } else if (attempt.rotate === 270) {
    ctx.translate(0, canvas.height);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(img, attempt.sx, attempt.sy, attempt.sw, attempt.sh, 0, 0, drawW, drawH);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (attempt.threshold) applyThreshold(imageData);
  const result = jsQR(imageData.data, canvas.width, canvas.height, {
    inversionAttempts: 'attemptBoth',
  });
  return result?.data || null;
}

/** Binarisasi Otsu: membantu foto poster yang kontrasnya rendah/berbayang. */
function applyThreshold(imageData: ImageData): void {
  const { data } = imageData;
  const histogram = new Array<number>(256).fill(0);
  const total = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    histogram[gray]++;
  }
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * histogram[i];
  let sumBackground = 0;
  let weightBackground = 0;
  let maxVariance = -1;
  let threshold = 128;
  for (let i = 0; i < 256; i++) {
    weightBackground += histogram[i];
    if (weightBackground === 0) continue;
    const weightForeground = total - weightBackground;
    if (weightForeground === 0) break;
    sumBackground += i * histogram[i];
    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sum - sumBackground) / weightForeground;
    const variance =
      weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;
    if (variance > maxVariance) {
      maxVariance = variance;
      threshold = i;
    }
  }
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const value = gray > threshold ? 255 : 0;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
    data[i + 3] = 255;
  }
}

/**
 * Membaca payload QR dari gambar (File unggahan atau data URL tersimpan)
 * memakai jsQR di canvas perangkat. Poster QRIS utuh sering gagal dipindai
 * sekali jalan, jadi dicoba beberapa strategi berurutan: ukuran penuh yang
 * dibatasi, skala turun bertahap, crop wilayah tengah (QR poster biasanya
 * di tengah), binarisasi kontras, dan putaran 90 derajat untuk foto miring.
 * Bila `accept` diberikan, strategi diteruskan sampai ada hasil yang lolos
 * pemeriksaan itu; hasil pertama yang terbaca tetap dikembalikan sebagai
 * cadangan bila tidak ada yang lolos.
 */
export async function decodeQrImage(
  source: File | string,
  accept?: (payload: string) => boolean,
): Promise<string | null> {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
  try {
    const img = await loadImage(url);
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return null;
    const side = Math.min(w, h);
    const full = { sx: 0, sy: 0, sw: w, sh: h };
    const attempts: DecodeAttempt[] = [
      { ...full, maxPx: 1600 },
      { ...full, maxPx: 1000 },
      // Crop tengah: buang teks/logo poster di sekeliling QR.
      { sx: (w - side) / 2, sy: (h - side) / 2, sw: side, sh: side, maxPx: 1000 },
      { sx: w * 0.125, sy: h * 0.125, sw: w * 0.75, sh: h * 0.75, maxPx: 1000 },
      { ...full, maxPx: 700 },
      { ...full, maxPx: 1200, threshold: true },
      {
        sx: (w - side) / 2,
        sy: (h - side) / 2,
        sw: side,
        sh: side,
        maxPx: 1000,
        threshold: true,
      },
      { ...full, maxPx: 1000, rotate: 90 },
      { ...full, maxPx: 1000, rotate: 270 },
    ];
    // QR kecil dari screenshot: perbesar supaya modulnya cukup besar.
    if (Math.max(w, h) < 700) attempts.push({ ...full, maxPx: 1400, upscale: true });

    let firstDecoded: string | null = null;
    const seen = new Set<string>();
    for (const attempt of attempts) {
      const key = [
        Math.round(attempt.sx),
        Math.round(attempt.sy),
        Math.round(attempt.sw),
        Math.round(attempt.sh),
        attempt.maxPx,
        attempt.rotate ?? 0,
        attempt.threshold ? 1 : 0,
      ].join(':');
      if (seen.has(key)) continue;
      seen.add(key);
      const data = scanAttempt(img, attempt);
      if (!data) continue;
      if (!accept || accept(data)) return data;
      firstDecoded ??= data;
    }
    return firstDecoded;
  } catch {
    return null;
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(url);
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gambar tidak bisa dibaca'));
    img.src = url;
  });
}
