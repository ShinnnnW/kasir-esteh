import { PrismaClient } from '@prisma/client';

// Satu instance untuk seluruh proses. Semua query lewat Prisma
// (parameterized), dilarang menyusun SQL dari string input (spec 8.12).
export const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});
