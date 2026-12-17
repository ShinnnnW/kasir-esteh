/**
 * Reset password pemilik dari server (spec 4.3), untuk keadaan SMTP belum
 * diatur atau pemilik terkunci di luar.
 *
 * Pakai (di dalam container api atau folder backend yang sudah di-build):
 *   npm run reset-owner-password -- email@toko.com
 *   npm run reset-owner-password -- email@toko.com --generate
 *
 * Tanpa --generate dan terminal interaktif: password diminta dua kali
 * (tidak ditampilkan). Dengan --generate atau non-interaktif: password
 * acak dibuat dan dicetak SEKALI di sini — catat lalu ganti setelah login.
 * Sesi lama pemilik dicabut (token_version naik + refresh token dicabut).
 */
import { randomBytes } from 'node:crypto';
import readline from 'node:readline';
import { prisma } from '../src/lib/prisma.js';
import { assertPasswordPolicy, hashPassword } from '../src/modules/auth/password.js';
import { normalizeEmail, revokeAllRefreshTokens } from '../src/modules/auth/auth.service.js';

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
    const stdin = process.stdin as NodeJS.ReadStream & { setRawMode?: (v: boolean) => void };
    process.stderr.write(question);
    let value = '';
    const onData = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      for (const ch of text) {
        if (ch === '\n' || ch === '\r') {
          stdin.removeListener('data', onData);
          stdin.setRawMode?.(false);
          process.stderr.write('\n');
          rl.close();
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          stdin.setRawMode?.(false);
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const generate = args.includes('--generate');
  const emailArg = args.find((a) => !a.startsWith('--'));
  if (!emailArg) {
    console.error('Pakai: npm run reset-owner-password -- email@toko.com [--generate]');
    process.exit(2);
  }
  const email = normalizeEmail(emailArg);
  const owner = await prisma.user.findUnique({ where: { email } });
  if (!owner || owner.role !== 'OWNER') {
    console.error(`Tidak ada akun pemilik dengan email ${email}.`);
    process.exit(1);
  }

  let newPassword: string;
  let generated = false;
  if (generate || !process.stdin.isTTY) {
    newPassword = randomBytes(12).toString('base64url');
    generated = true;
  } else {
    const first = await promptHidden('Password baru: ');
    const second = await promptHidden('Ulangi password baru: ');
    if (first !== second) {
      console.error('Password dan ulangi password harus sama.');
      process.exit(1);
    }
    newPassword = first;
  }

  try {
    assertPasswordPolicy(newPassword);
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'Password belum memenuhi syarat.');
    process.exit(1);
  }

  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: owner.id },
      data: {
        passwordHash,
        mustChangePassword: false,
        tokenVersion: { increment: 1 },
      },
    });
    await revokeAllRefreshTokens(tx, owner.id);
  });

  console.log(`Password pemilik ${email} berhasil diganti. Semua sesi lama dicabut.`);
  if (generated) {
    console.log(`Password baru (dicetak sekali, segera ganti setelah login): ${newPassword}`);
  }
}

main()
  .catch((err: unknown) => {
    console.error('Gagal:', err instanceof Error ? err.message : 'unknown');
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
