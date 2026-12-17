// Entry Vercel Serverless Function: seluruh backend Express yang sama
// (auth, sync, health) jalan di bawah /api/* satu project dengan
// frontend, jadi user tidak butuh Render/kartu. Rewrite di vercel.json
// mengarahkan /api/* ke file ini; handler memotong awalan /api sebelum
// masuk router Express (lihat backend/src/serverless.ts).
import handler from '../backend/src/serverless.js';

export default handler;
