import { Prisma, type User } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { AppError, errors } from '../../middleware/errorHandler.js';
import { assertPasswordPolicy, hashPassword } from '../auth/password.js';
import { normalizeEmail, revokeAllRefreshTokens } from '../auth/auth.service.js';

function toCashierSummary(user: User) {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

export async function listCashiers(shopId: string) {
  const cashiers = await prisma.user.findMany({
    where: { shopId, role: 'CASHIER' },
    orderBy: { createdAt: 'asc' },
  });
  return cashiers.map(toCashierSummary);
}

export async function createCashier(
  shopId: string,
  input: { fullName: string; email: string; password: string },
) {
  assertPasswordPolicy(input.password);
  const email = normalizeEmail(input.email);
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    throw errors.conflict('Email sudah dipakai akun lain. Pakai email lain.');
  }
  const passwordHash = await hashPassword(input.password);
  try {
    const user = await prisma.user.create({
      data: {
        shopId,
        fullName: input.fullName.trim(),
        email,
        passwordHash,
        role: 'CASHIER',
        mustChangePassword: true,
      },
    });
    return toCashierSummary(user);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw errors.conflict('Email sudah dipakai akun lain. Pakai email lain.');
    }
    throw err;
  }
}

async function findCashierOr404(shopId: string, cashierId: string): Promise<User> {
  const user = await prisma.user.findFirst({ where: { id: cashierId, shopId } });
  if (!user || user.role !== 'CASHIER') {
    throw errors.notFound('Akun kasir tidak ditemukan.');
  }
  return user;
}

export async function setCashierActive(
  shopId: string,
  callerId: string,
  cashierId: string,
  isActive: boolean,
) {
  if (cashierId === callerId) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Pemilik tidak bisa menonaktifkan akunnya sendiri.',
    );
  }
  const cashier = await findCashierOr404(shopId, cashierId);

  if (isActive) {
    const updated = await prisma.user.update({
      where: { id: cashier.id },
      data: { isActive: true },
    });
    return toCashierSummary(updated);
  }

  // Nonaktifkan: naikkan token_version + cabut semua refresh, sesi langsung mati.
  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: cashier.id },
      data: { isActive: false, tokenVersion: { increment: 1 } },
    });
    await revokeAllRefreshTokens(tx, cashier.id);
    return user;
  });
  return toCashierSummary(updated);
}

export async function resetCashierPassword(
  shopId: string,
  callerId: string,
  cashierId: string,
  newPassword: string,
) {
  if (cashierId === callerId) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Gunakan menu ganti password untuk akun pemilik.',
    );
  }
  const cashier = await findCashierOr404(shopId, cashierId);
  assertPasswordPolicy(newPassword);
  const passwordHash = await hashPassword(newPassword);

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: cashier.id },
      data: {
        passwordHash,
        mustChangePassword: true,
        tokenVersion: { increment: 1 },
      },
    });
    await revokeAllRefreshTokens(tx, cashier.id);
    return user;
  });
  return toCashierSummary(updated);
}
