import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, errors } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requireRole } from '../../middleware/requireRole.js';
import * as cashiersService from './cashiers.service.js';

const createCashierSchema = z.object({
  fullName: z
    .string({ required_error: 'Nama kasir wajib diisi.' })
    .trim()
    .min(1, 'Nama kasir wajib diisi.')
    .max(100, 'Nama kasir maksimal 100 karakter.'),
  email: z
    .string({ required_error: 'Email wajib diisi.' })
    .trim()
    .max(254, 'Format email belum benar. Contoh: nama@email.com')
    .email('Format email belum benar. Contoh: nama@email.com'),
  password: z
    .string({ required_error: 'Password sementara wajib diisi.' })
    .min(1, 'Password sementara wajib diisi.')
    .max(1024, 'Password maksimal 128 karakter.'),
});

const setActiveSchema = z.object({
  isActive: z.boolean({ required_error: 'Status aktif wajib diisi.' }),
});

const resetPasswordSchema = z.object({
  password: z
    .string({ required_error: 'Password sementara wajib diisi.' })
    .min(1, 'Password sementara wajib diisi.')
    .max(1024, 'Password maksimal 128 karakter.'),
});

const uuidSchema = z.string().uuid();
function cashierIdParam(raw: string): string {
  if (!uuidSchema.safeParse(raw).success) {
    throw errors.notFound('Akun kasir tidak ditemukan.');
  }
  return raw;
}

// Semua endpoint kasir khusus OWNER, dicek di server (spec 8.13).
export const cashiersRouter = Router();
cashiersRouter.use(requireAuth, requireRole('OWNER'));

cashiersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ cashiers: await cashiersService.listCashiers(req.authUser!.shopId) });
  }),
);

cashiersRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = createCashierSchema.parse(req.body);
    const cashier = await cashiersService.createCashier(req.authUser!.shopId, body);
    res.status(201).json({ cashier });
  }),
);

cashiersRouter.patch(
  '/:id/active',
  asyncHandler(async (req, res) => {
    const body = setActiveSchema.parse(req.body);
    const cashier = await cashiersService.setCashierActive(
      req.authUser!.shopId,
      req.authUser!.id,
      cashierIdParam(req.params.id),
      body.isActive,
    );
    res.json({ cashier });
  }),
);

cashiersRouter.post(
  '/:id/reset-password',
  asyncHandler(async (req, res) => {
    const body = resetPasswordSchema.parse(req.body);
    const cashier = await cashiersService.resetCashierPassword(
      req.authUser!.shopId,
      req.authUser!.id,
      cashierIdParam(req.params.id),
      body.password,
    );
    res.json({ cashier });
  }),
);
