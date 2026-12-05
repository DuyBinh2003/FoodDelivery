/**
 * Migration: create_voucher_order_settlement
 * Mở rộng bảng t_order cho Multi-layer Voucher Stacking & đối soát nguồn tài trợ,
 * đồng thời bổ sung user_voucher_id cho t_voucher_reservation và restaurant_id cho t_voucher_usage.
 *
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  const schema = 'schema_order';

  // 1. Mở rộng bảng t_order lưu trữ đầy đủ breakdown voucher đa tầng
  pgm.addColumns(
    { schema, name: 't_order' },
    {
      food_discount: { type: 'numeric(15,2)', notNull: true, default: 0 },
      shipping_discount: { type: 'numeric(15,2)', notNull: true, default: 0 },
      platform_voucher_discount: { type: 'numeric(15,2)', notNull: true, default: 0 },
      merchant_voucher_discount: { type: 'numeric(15,2)', notNull: true, default: 0 },
      partner_voucher_discount: { type: 'numeric(15,2)', notNull: true, default: 0 },
      applied_vouchers: { type: 'jsonb', notNull: true, default: pgm.func("'[]'::jsonb") },
    },
    { ifNotExists: true },
  );

  // 2. Mở rộng t_voucher_reservation gắn chính xác bản ghi t_user_voucher
  pgm.addColumns(
    { schema, name: 't_voucher_reservation' },
    {
      user_voucher_id: { type: 'uuid', nullable: true },
    },
    { ifNotExists: true },
  );

  pgm.createIndex({ schema, name: 't_voucher_reservation' }, ['order_id', 'status'], {
    ifNotExists: true,
  });

  // 3. Mở rộng t_voucher_usage lưu restaurant_id phục vụ báo cáo đối soát quán
  pgm.addColumns(
    { schema, name: 't_voucher_usage' },
    {
      restaurant_id: { type: 'uuid', nullable: true },
    },
    { ifNotExists: true },
  );

  // 4. Index tối ưu truy vấn quản trị voucher theo nhà hàng và trạng thái
  pgm.createIndex({ schema, name: 'm_voucher' }, ['sponsor_type', 'restaurant_id', 'is_active'], {
    ifNotExists: true,
  });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  const schema = 'schema_order';

  pgm.dropIndex({ schema, name: 'm_voucher' }, ['sponsor_type', 'restaurant_id', 'is_active'], {
    ifExists: true,
  });
  pgm.dropColumns({ schema, name: 't_voucher_usage' }, ['restaurant_id'], { ifExists: true });
  pgm.dropIndex({ schema, name: 't_voucher_reservation' }, ['order_id', 'status'], {
    ifExists: true,
  });
  pgm.dropColumns({ schema, name: 't_voucher_reservation' }, ['user_voucher_id'], { ifExists: true });
  pgm.dropColumns(
    { schema, name: 't_order' },
    [
      'food_discount',
      'shipping_discount',
      'platform_voucher_discount',
      'merchant_voucher_discount',
      'partner_voucher_discount',
      'applied_vouchers',
    ],
    { ifExists: true },
  );
};
