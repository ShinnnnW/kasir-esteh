-- Migrasi sync antar-device (web + APK) Kasir Es Teh.
-- Semua tabel terikat shop_id; id entitas dari klien unik per toko
-- (primary key komposit shop_id + id). Bentuk entitas disimpan sebagai
-- payload JSONB; kolom terpisah hanya untuk hitungan server:
-- updated_at_ms + deleted (LWW/tombstone), stok produk, nomor tampil
-- order, counter nomor per tanggal, dan change log (seq) untuk pull.

CREATE TABLE "sync_categories" (
    "shop_id" UUID NOT NULL,
    "id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "updated_at_ms" BIGINT NOT NULL,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "sync_categories_pkey" PRIMARY KEY ("shop_id", "id")
);

CREATE TABLE "sync_products" (
    "shop_id" UUID NOT NULL,
    "id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "updated_at_ms" BIGINT NOT NULL,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "sync_products_pkey" PRIMARY KEY ("shop_id", "id")
);

CREATE TABLE "sync_discount_codes" (
    "shop_id" UUID NOT NULL,
    "id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "updated_at_ms" BIGINT NOT NULL,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "sync_discount_codes_pkey" PRIMARY KEY ("shop_id", "id")
);

CREATE TABLE "sync_orders" (
    "shop_id" UUID NOT NULL,
    "id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "display_number" TEXT NOT NULL,
    "order_date" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "sync_orders_pkey" PRIMARY KEY ("shop_id", "id")
);

CREATE INDEX "sync_orders_shop_id_order_date_idx" ON "sync_orders"("shop_id", "order_date");

CREATE TABLE "sync_stock_adjustments" (
    "shop_id" UUID NOT NULL,
    "id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at_ms" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sync_stock_adjustments_pkey" PRIMARY KEY ("shop_id", "id")
);

CREATE INDEX "sync_stock_adjustments_shop_id_product_id_idx" ON "sync_stock_adjustments"("shop_id", "product_id");

CREATE TABLE "sync_settings" (
    "shop_id" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "updated_at_ms" BIGINT NOT NULL,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "sync_settings_pkey" PRIMARY KEY ("shop_id")
);

CREATE TABLE "sync_changes" (
    "seq" BIGSERIAL NOT NULL,
    "shop_id" UUID NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "payload" JSONB,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sync_changes_pkey" PRIMARY KEY ("seq")
);

CREATE INDEX "sync_changes_shop_id_seq_idx" ON "sync_changes"("shop_id", "seq");

CREATE TABLE "sync_order_counters" (
    "shop_id" UUID NOT NULL,
    "order_date" TEXT NOT NULL,
    "last_number" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "sync_order_counters_pkey" PRIMARY KEY ("shop_id", "order_date")
);

ALTER TABLE "sync_categories" ADD CONSTRAINT "sync_categories_shop_id_fkey"
    FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sync_products" ADD CONSTRAINT "sync_products_shop_id_fkey"
    FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sync_discount_codes" ADD CONSTRAINT "sync_discount_codes_shop_id_fkey"
    FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sync_orders" ADD CONSTRAINT "sync_orders_shop_id_fkey"
    FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sync_stock_adjustments" ADD CONSTRAINT "sync_stock_adjustments_shop_id_fkey"
    FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sync_settings" ADD CONSTRAINT "sync_settings_shop_id_fkey"
    FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sync_changes" ADD CONSTRAINT "sync_changes_shop_id_fkey"
    FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sync_order_counters" ADD CONSTRAINT "sync_order_counters_shop_id_fkey"
    FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
