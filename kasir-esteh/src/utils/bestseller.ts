import type { Order, Product } from '../types';

/** Jumlah qty terjual per produk, hanya dari order lunas (PAID). */
export function salesByProduct(orders: Order[]): Map<string, number> {
  const sales = new Map<string, number>();
  for (const order of orders) {
    if (order.status !== 'PAID') continue;
    for (const item of order.items) {
      sales.set(item.productId, (sales.get(item.productId) ?? 0) + item.qty);
    }
  }
  return sales;
}

/**
 * Produk terlaris yang dapat badge Rekomendasi: maksimal 3 teratas yang
 * benar-benar pernah terjual. Seri diurutkan nama supaya stabil.
 */
export function recommendedIds(products: Product[], sales: Map<string, number>): Set<string> {
  const sold = products
    .filter((p) => (sales.get(p.id) ?? 0) > 0)
    .sort(
      (a, b) =>
        (sales.get(b.id) ?? 0) - (sales.get(a.id) ?? 0) ||
        a.name.localeCompare(b.name, 'id'),
    );
  return new Set(sold.slice(0, 3).map((p) => p.id));
}

/** Urutan paling laku: penjualan terbanyak di atas, sisanya urut nama (stabil). */
export function sortByBestSeller(products: Product[], sales: Map<string, number>): Product[] {
  return [...products].sort(
    (a, b) =>
      (sales.get(b.id) ?? 0) - (sales.get(a.id) ?? 0) ||
      a.name.localeCompare(b.name, 'id'),
  );
}
