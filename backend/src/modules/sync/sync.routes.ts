import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { asyncHandler, errors } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import * as syncService from './sync.service.js';
import type { SyncPushInput } from './sync.service.js';

// ------------------------------------------------------------ rate limit ---

// Sync dipanggil berkala dari beberapa device; 120/menit/IP cukup longgar
// untuk pemakaian wajar, cukup ketat untuk menahan penyalahgunaan.
const syncLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    const err = errors.tooMany();
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
  },
});

// -------------------------------------------------------------- validasi ---
// Ketat pada field kontrak, tetapi field opsional yang sah (termasuk null)
// diterima, dan field tambahan dipertahankan apa adanya di payload
// (passthrough) supaya bentuk entitas fleksibel.

const MAX_PER_KIND = 500;
const MAX_IMAGE_CHARS = 800_000;
// Batas ms epoch wajar (tahun 2100) untuk updatedAt/createdAt klien.
const MAX_MS = 4_102_444_800_000;

const idSchema = z
  .string({ required_error: 'ID data wajib ada.' })
  .min(1, 'ID data tidak valid.')
  .max(128, 'ID data tidak valid.')
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/, 'ID data tidak valid.');

const msSchema = z
  .number({ required_error: 'Waktu data wajib ada.' })
  .int('Waktu data tidak valid.')
  .min(0, 'Waktu data tidak valid.')
  .max(MAX_MS, 'Waktu data tidak valid.');

// Timestamp selain updatedAt: ms epoch atau string ISO, dua-duanya sah.
const timestampSchema = z.union([
  msSchema,
  z
    .string()
    .max(64, 'Waktu data tidak valid.')
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Waktu data tidak valid.'),
]);

const nameSchema = (label: string, max = 200) =>
  z
    .string({ required_error: `${label} wajib diisi.` })
    .min(1, `${label} wajib diisi.`)
    .max(max, `${label} maksimal ${max} karakter.`);

const moneySchema = z
  .number({ required_error: 'Nominal wajib diisi.' })
  .finite('Nominal tidak valid.')
  .min(0, 'Nominal tidak boleh negatif.')
  .max(1_000_000_000_000, 'Nominal terlalu besar.');

const imageSchema = z
  .string()
  .max(MAX_IMAGE_CHARS, 'Gambar terlalu besar. Pakai gambar yang lebih kecil.')
  .nullable()
  .optional();

const variantSchema = z.enum(['gula', 'pedas']).nullable().optional();

const categorySchema = z
  .object({
    id: idSchema,
    name: nameSchema('Nama kategori'),
    updatedAt: msSchema,
    deleted: z.boolean().optional(),
  })
  .passthrough();

const productSchema = z
  .object({
    id: idSchema,
    name: nameSchema('Nama produk'),
    price: moneySchema,
    stock: z
      .number({ required_error: 'Stok wajib diisi.' })
      .int('Stok harus bilangan bulat.')
      .min(0, 'Stok tidak boleh negatif.')
      .max(1_000_000_000, 'Stok terlalu besar.'),
    categoryId: idSchema.nullable().optional(),
    description: z.string().max(2000, 'Deskripsi maksimal 2000 karakter.').nullable().optional(),
    imageData: imageSchema,
    variant: variantSchema,
    color: nameSchema('Warna produk', 64),
    unit: z.string().max(32, 'Satuan maksimal 32 karakter.').nullable().optional(),
    createdAt: timestampSchema,
    updatedAt: msSchema,
    deleted: z.boolean().optional(),
  })
  .passthrough();

const discountCodeSchema = z
  .object({
    id: idSchema,
    code: nameSchema('Kode diskon', 64),
    mode: z.enum(['nominal', 'persen'], {
      errorMap: () => ({ message: 'Mode diskon tidak valid.' }),
    }),
    value: moneySchema,
    active: z.boolean({ required_error: 'Status kode diskon wajib ada.' }),
    createdAt: timestampSchema,
    updatedAt: msSchema,
    deleted: z.boolean().optional(),
  })
  .passthrough()
  .refine((v) => v.mode !== 'persen' || v.value <= 100, {
    message: 'Diskon persen maksimal 100.',
    path: ['value'],
  });

const orderItemSchema = z
  .object({
    productId: idSchema,
    name: nameSchema('Nama produk'),
    price: moneySchema,
    qty: z
      .number({ required_error: 'Jumlah wajib diisi.' })
      .int('Jumlah harus bilangan bulat.')
      .min(1, 'Jumlah minimal 1.')
      .max(100_000, 'Jumlah terlalu besar.'),
    variant: variantSchema,
    variantLevel: z
      .union([z.string().max(64, 'Level varian tidak valid.'), z.number().finite()])
      .nullable()
      .optional(),
  })
  .passthrough();

const orderSchema = z
  .object({
    id: idSchema,
    number: nameSchema('Nomor pesanan', 32),
    type: nameSchema('Tipe pesanan', 64),
    items: z
      .array(orderItemSchema)
      .min(1, 'Pesanan harus berisi minimal satu item.')
      .max(200, 'Item pesanan terlalu banyak.'),
    subtotal: moneySchema,
    discount: moneySchema,
    discountCode: z.string().max(64, 'Kode diskon tidak valid.').nullable().optional(),
    total: moneySchema,
    paymentMethod: z.enum(['DANA_QR', 'TUNAI'], {
      errorMap: () => ({ message: 'Metode pembayaran tidak valid.' }),
    }),
    cashReceived: moneySchema.nullable().optional(),
    change: moneySchema.nullable().optional(),
    status: z.enum(['PAID', 'CANCELLED'], {
      errorMap: () => ({ message: 'Status pesanan tidak valid.' }),
    }),
    cashierId: z.string().max(128, 'ID kasir tidak valid.').nullable().optional(),
    cashierName: z.string().max(200, 'Nama kasir tidak valid.').nullable().optional(),
    createdAt: timestampSchema,
    paidAt: timestampSchema.nullable().optional(),
    cancelledAt: timestampSchema.nullable().optional(),
    historical: z.boolean().optional(),
  })
  .passthrough();

const stockAdjustmentSchema = z
  .object({
    id: idSchema,
    productId: idSchema,
    delta: z
      .number({ required_error: 'Perubahan stok wajib diisi.' })
      .int('Perubahan stok harus bilangan bulat.')
      .min(-1_000_000_000, 'Perubahan stok terlalu besar.')
      .max(1_000_000_000, 'Perubahan stok terlalu besar.'),
    createdAt: timestampSchema,
  })
  .passthrough();

const settingsSchema = z
  .object({
    shopName: nameSchema('Nama toko'),
    lowStockThreshold: z
      .number({ required_error: 'Ambang stok rendah wajib diisi.' })
      .int('Ambang stok rendah harus bilangan bulat.')
      .min(0, 'Ambang stok rendah tidak boleh negatif.')
      .max(1_000_000_000, 'Ambang stok rendah terlalu besar.'),
    danaQrImage: imageSchema,
    qrisPayload: z.string().max(10_000, 'Payload QRIS tidak valid.').nullable().optional(),
    updatedAt: msSchema,
  })
  .passthrough();

const pushSchema = z.object({
  deviceId: idSchema,
  categories: z
    .array(categorySchema)
    .max(MAX_PER_KIND, `Kategori maksimal ${MAX_PER_KIND} per kiriman.`)
    .optional(),
  products: z
    .array(productSchema)
    .max(MAX_PER_KIND, `Produk maksimal ${MAX_PER_KIND} per kiriman.`)
    .optional(),
  discountCodes: z
    .array(discountCodeSchema)
    .max(MAX_PER_KIND, `Kode diskon maksimal ${MAX_PER_KIND} per kiriman.`)
    .optional(),
  orders: z
    .array(orderSchema)
    .max(MAX_PER_KIND, `Pesanan maksimal ${MAX_PER_KIND} per kiriman.`)
    .optional(),
  stockAdjustments: z
    .array(stockAdjustmentSchema)
    .max(MAX_PER_KIND, `Penyesuaian stok maksimal ${MAX_PER_KIND} per kiriman.`)
    .optional(),
  settings: settingsSchema.nullable().optional(),
});

const pullQuerySchema = z.object({
  since: z.coerce
    .number({ invalid_type_error: 'Kursor pull tidak valid.' })
    .int('Kursor pull tidak valid.')
    .min(0, 'Kursor pull tidak valid.')
    .default(0),
  // limit di atas 500 dijepit ke 500, bukan ditolak.
  limit: z.coerce
    .number({ invalid_type_error: 'Limit pull tidak valid.' })
    .int('Limit pull tidak valid.')
    .min(1, 'Limit pull tidak valid.')
    .default(500)
    .transform((v) => Math.min(v, 500)),
});

// ----------------------------------------------------------------- rute ---

export const syncRouter = Router();
syncRouter.use(requireAuth, syncLimiter);

syncRouter.post(
  '/push',
  asyncHandler(async (req, res) => {
    const body = pushSchema.parse(req.body ?? {});
    const result = await syncService.pushSync(req.authUser!, body as SyncPushInput);
    res.json(result);
  }),
);

syncRouter.get(
  '/pull',
  asyncHandler(async (req, res) => {
    const query = pullQuerySchema.parse(req.query);
    const result = await syncService.pullSync(req.authUser!.shopId, query.since, query.limit);
    res.json(result);
  }),
);
