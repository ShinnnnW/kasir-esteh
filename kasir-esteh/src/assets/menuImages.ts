import esTehLeci from './menu/es-teh-leci.svg';
import esTehLemon from './menu/es-teh-lemon.svg';
import esTehManis from './menu/es-teh-manis.svg';
import esTehMarkisa from './menu/es-teh-markisa.svg';
import esTehSusu from './menu/es-teh-susu.svg';
import indomieGoreng from './menu/indomie-goreng.svg';
import tehMelati from './menu/teh-melati.svg';

/**
 * Ilustrasi menu bawaan (flat, satu sistem visual: latar krem, lingkaran
 * warna varian, outline tinta, sedotan cyan). Dipakai untuk produk seed
 * dan untuk mengisi produk lama yang belum punya foto, sekali saja.
 * Foto pilihan pengguna tidak pernah ditimpa.
 */
const DEFAULT_MENU_IMAGES: Record<string, string> = {
  'es teh leci': esTehLeci,
  'es teh lemon': esTehLemon,
  'es teh manis': esTehManis,
  'es teh markisa': esTehMarkisa,
  'es teh susu': esTehSusu,
  'indomie goreng': indomieGoreng,
  'teh melati': tehMelati,
};

export function defaultMenuImage(name: string): string | undefined {
  return DEFAULT_MENU_IMAGES[name.trim().toLowerCase()];
}
