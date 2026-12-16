import type { OrderItem, VariantKind } from '../types';

export interface VariantOption {
  value: string;
  /** Label lengkap untuk riwayat/ekspor, mis. "Ekstra pedas". */
  label: string;
  /** Label pendek untuk chip di panel Pesanan. */
  short: string;
}

export const VARIANT_TITLE: Record<VariantKind, string> = {
  gula: 'Gula',
  pedas: 'Pedas',
};

export const VARIANT_OPTIONS: Record<VariantKind, VariantOption[]> = {
  gula: [
    { value: 'tanpa', label: 'Tanpa gula', short: 'Tanpa' },
    { value: 'sedikit', label: 'Sedikit', short: 'Sedikit' },
    { value: 'normal', label: 'Normal', short: 'Normal' },
    { value: 'ekstra', label: 'Ekstra', short: 'Ekstra' },
  ],
  pedas: [
    { value: 'tidak', label: 'Tidak pedas', short: 'Tidak' },
    { value: 'sedang', label: 'Sedang', short: 'Sedang' },
    { value: 'pedas', label: 'Pedas', short: 'Pedas' },
    { value: 'ekstra', label: 'Ekstra pedas', short: 'Ekstra' },
  ],
};

/**
 * Tingkat default per jenis: gula Normal; pedas Sedang, karena mie yang
 * dijual umumnya memang pedas sedang dan pembeli yang tidak minta apa-apa
 * mengharapkan rasa standarnya, bukan tanpa pedas sama sekali.
 */
export function defaultVariantLevel(kind: VariantKind): string {
  return kind === 'gula' ? 'normal' : 'sedang';
}

export function variantOption(kind: VariantKind, level: string | undefined): VariantOption {
  const options = VARIANT_OPTIONS[kind];
  return (
    options.find((o) => o.value === level) ??
    options.find((o) => o.value === defaultVariantLevel(kind)) ??
    options[0]
  );
}

/** Label jelas untuk riwayat/ekspor, mis. "Gula: Sedikit" / "Pedas: Ekstra pedas". */
export function variantLabel(kind: VariantKind, level: string | undefined): string {
  return `${VARIANT_TITLE[kind]}: ${variantOption(kind, level).label}`;
}

/** Nama item untuk riwayat/ekspor, pilihan tambahan ikut bila ada. */
export function orderItemName(item: OrderItem): string {
  return item.variant ? `${item.name} (${variantLabel(item.variant, item.variantLevel)})` : item.name;
}

/**
 * Pilihan tambahan bawaan berdasarkan nama kategori, untuk produk baru dan
 * migrasi data lama. Pemilik tetap bisa menggantinya di form produk.
 */
export function defaultVariantForCategory(categoryName: string | undefined): VariantKind | undefined {
  const name = (categoryName ?? '').trim().toLowerCase();
  if (name === 'es teh') return 'gula';
  if (name.includes('mie')) return 'pedas';
  return undefined;
}
