import { PrismaClient } from '@prisma/client';

// Satu instance untuk seluruh proses. Di serverless (Vercel) instance
// disimpan di globalThis supaya request hangat memakai client yang sama
// dan tidak membuka koneksi baru ke Neon tiap request. Semua query
// lewat Prisma (parameterized), dilarang menyusun SQL dari string
// input (spec 8.12).
const globalForPrisma = globalThis as unknown as {
  kasirPrisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.kasirPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

globalForPrisma.kasirPrisma = prisma;
