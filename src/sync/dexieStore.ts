import { db, SETTINGS_ID } from '../db/db';
import { useActiveOrder } from '../store/store';
import type { IdRemap, LocalData, OutboxEntry, SyncLocalStore } from './types';

/** Adapter Dexie untuk engine sync; data kasir tetap di tabel yang sama. */
export const dexieSyncStore: SyncLocalStore = {
  async load(): Promise<LocalData> {
    const [categories, products, discountCodes, orders, stockLogs, settings] =
      await Promise.all([
        db.categories.toArray(),
        db.products.toArray(),
        db.discountCodes.toArray(),
        db.orders.toArray(),
        db.stockLogs.toArray(),
        db.settings.get(SETTINGS_ID),
      ]);
    return {
      categories,
      products,
      discountCodes,
      orders,
      stockLogs,
      settings: settings ?? null,
    };
  },

  async putCategory(category) {
    await db.categories.put(category);
  },
  async deleteCategory(id) {
    await db.categories.delete(id);
  },
  async putProduct(product) {
    await db.products.put(product);
  },
  async deleteProduct(id) {
    await db.products.delete(id);
    useActiveOrder.getState().removeItem(id);
  },
  async putDiscountCode(code) {
    await db.discountCodes.put(code);
  },
  async deleteDiscountCode(id) {
    await db.discountCodes.delete(id);
  },
  async putOrder(order) {
    await db.orders.put(order);
  },
  async putStockLog(log) {
    await db.stockLogs.put(log);
  },
  async putSettings(settings) {
    await db.settings.put({ ...settings, id: SETTINGS_ID });
  },

  async remapIds(remap: IdRemap) {
    await db.transaction(
      'rw',
      [db.categories, db.products, db.discountCodes, db.orders, db.stockLogs],
      async () => {
        for (const [oldId, newId] of remap.categories) {
          const category = await db.categories.get(oldId);
          if (category) {
            await db.categories.delete(oldId);
            await db.categories.put({ ...category, id: newId });
          }
          const affected = await db.products.where('categoryId').equals(oldId).toArray();
          for (const product of affected) {
            await db.products.update(product.id, { categoryId: newId });
          }
        }
        for (const [oldId, newId] of remap.products) {
          const product = await db.products.get(oldId);
          if (product) {
            await db.products.delete(oldId);
            await db.products.put({ ...product, id: newId });
          }
          const logs = await db.stockLogs.where('productId').equals(oldId).toArray();
          for (const log of logs) {
            await db.stockLogs.update(log.id, { productId: newId });
          }
          const orders = await db.orders.toArray();
          for (const order of orders) {
            if (order.items.some((item) => item.productId === oldId)) {
              await db.orders.put({
                ...order,
                items: order.items.map((item) =>
                  item.productId === oldId ? { ...item, productId: newId } : item,
                ),
              });
            }
          }
        }
        for (const [oldId, newId] of remap.discountCodes) {
          const code = await db.discountCodes.get(oldId);
          if (code) {
            await db.discountCodes.delete(oldId);
            await db.discountCodes.put({ ...code, id: newId });
          }
        }
      },
    );
    // Keranjang aktif ikut dipetakan supaya item tidak yatim.
    if (remap.products.size > 0) {
      const state = useActiveOrder.getState();
      const items = state.items.map((item) => {
        const mapped = remap.products.get(item.productId);
        return mapped ? { ...item, productId: mapped } : item;
      });
      useActiveOrder.setState({ items });
    }
  },

  async getMeta(key) {
    const record = await db.syncMeta.get(key);
    return record?.value;
  },
  async setMeta(key, value) {
    await db.syncMeta.put({ key, value });
  },
  async deleteMeta(key) {
    await db.syncMeta.delete(key);
  },

  async outboxAdd(entry: OutboxEntry) {
    await db.outbox.put(entry);
  },
  async outboxList(shopKey) {
    return db.outbox.where('shopKey').equals(shopKey).sortBy('createdAt');
  },
  async outboxRemove(id) {
    await db.outbox.delete(id);
  },
  async outboxClear(shopKey) {
    await db.outbox.where('shopKey').equals(shopKey).delete();
  },
};
