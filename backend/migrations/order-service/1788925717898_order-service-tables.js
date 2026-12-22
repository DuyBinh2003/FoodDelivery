/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  const schema = 'schema_order';
  // Checkout is private until payment/benefit processing hands it off to the order lifecycle.
  pgm.sql(`
    CREATE TABLE schema_order.t_checkout_attempt (
      id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      customer_id uuid NOT NULL,
      delivery_key varchar(64) NOT NULL,
      selection jsonb NOT NULL,
      confirmation varchar(64) NOT NULL,
      result jsonb,
      closed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      is_deleted boolean NOT NULL DEFAULT false,
      UNIQUE (customer_id, id),
      CHECK (result IS NULL OR (result ? 'status' AND result->>'status' IN ('READY', 'RECONFIRM', 'REJECTED')))
    );
    CREATE UNIQUE INDEX uq_checkout_active_delivery
      ON schema_order.t_checkout_attempt (customer_id, delivery_key)
      WHERE closed_at IS NULL AND NOT is_deleted;
    CREATE UNIQUE INDEX uq_checkout_order_id
      ON schema_order.t_checkout_attempt ((result->>'order_id'))
      WHERE result->>'status' = 'READY';

    CREATE TABLE schema_order.t_checkout_request (
      id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      customer_id uuid NOT NULL,
      request_id uuid NOT NULL,
      request_key varchar(64) NOT NULL,
      attempt_id uuid NOT NULL,
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      is_deleted boolean NOT NULL DEFAULT false,
      UNIQUE (customer_id, request_id),
      FOREIGN KEY (customer_id, attempt_id)
        REFERENCES schema_order.t_checkout_attempt (customer_id, id) ON DELETE RESTRICT
    );

    CREATE TABLE schema_order.t_checkout_session (
      id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      customer_id uuid NOT NULL,
      restaurant_id uuid NOT NULL,
      attempt_id uuid NOT NULL UNIQUE,
      order_id uuid NOT NULL UNIQUE,
      expires_at timestamptz NOT NULL,
      phase varchar(20) NOT NULL CHECK (phase IN (
        'HOLDING','CHARGING','PENDING','FAILED','CANCELLING','RELEASING','CANCELLED',
        'REVIEW','COMMITTING','HANDOFF','NOTIFYING','SENT'
      )),
      payment_request_id uuid NOT NULL,
      payment_action varchar(5) NOT NULL CHECK (payment_action IN ('START','RETRY')),
      receipt jsonb,
      vouchers jsonb NOT NULL DEFAULT '[]',
      handoff jsonb,
      reason text,
      revision integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      is_deleted boolean NOT NULL DEFAULT false,
      FOREIGN KEY (customer_id, attempt_id)
        REFERENCES schema_order.t_checkout_attempt (customer_id, id) ON DELETE RESTRICT
    );
    CREATE INDEX ix_checkout_session_deadline ON schema_order.t_checkout_session (expires_at)
      WHERE phase NOT IN ('CANCELLED','SENT') AND NOT is_deleted;
    CREATE TABLE schema_order.t_checkout_reconciliation (
      id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), order_id uuid NOT NULL UNIQUE REFERENCES schema_order.t_checkout_session(order_id),
      revision integer NOT NULL DEFAULT 0, state text NOT NULL DEFAULT 'OPEN', owner_id uuid,
      first_contact_at timestamptz, customer_response_at timestamptz, response text,
      evidence jsonb NOT NULL DEFAULT '[]', automatic_evidence jsonb NOT NULL DEFAULT '[]', accepted_transaction_id text, accepted_provider text,
      audit jsonb NOT NULL DEFAULT '[]', next_check_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      is_deleted boolean NOT NULL DEFAULT false
    );
    CREATE TABLE schema_order.t_checkout_refund (
      id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), order_id uuid NOT NULL REFERENCES schema_order.t_checkout_session(order_id),
      provider text NOT NULL, transaction_id text NOT NULL, amount bigint NOT NULL CHECK(amount>0),
      state text NOT NULL DEFAULT 'REQUIRED', refund_ref text, audit jsonb NOT NULL DEFAULT '[]',
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      is_deleted boolean NOT NULL DEFAULT false, UNIQUE(provider,transaction_id)
    );
  `);
  
  pgm.createTable({ schema, name: 't_order' }, {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('uuid_generate_v4()') },
    customer_id: { type: 'uuid', notNull: true }, // Logical FK
    restaurant_id: { type: 'uuid', notNull: true }, // Logical FK
    driver_id: { type: 'uuid' }, // Logical FK, Nullable
    subtotal: { type: 'numeric(15,2)', notNull: true, default: 0 },
    delivery_fee: { type: 'numeric(15,2)', notNull: true, default: 15000 },
    total_amount: { type: 'numeric(15,2)', notNull: true },
    points_used: { type: 'integer', notNull: true, default: 0 },
    points_discount: { type: 'numeric(15,2)', notNull: true, default: 0 },
    points_earned: { type: 'integer', notNull: true, default: 0 },
    voucher_id: { type: 'uuid' },
    voucher_code: { type: 'varchar(50)' },
    voucher_discount: { type: 'numeric(15,2)', notNull: true, default: 0 },
    status: { type: 'varchar(50)', notNull: true, default: "'PENDING'" },
    delivery_address: { type: 'text', notNull: true },
    delivery_lat: { type: 'numeric(10,8)' },
    delivery_lng: { type: 'numeric(11,8)' },
    recipient_name: { type: 'varchar(255)' },
    recipient_phone: { type: 'varchar(20)' },
    note: { type: 'text' },
    estimated_delivery_time: { type: 'timestamptz' },
    payment_method: { type: 'varchar(50)', notNull: true, default: "'CASH'" },
    cooking_at: { type: 'timestamptz' },
    ready_at: { type: 'timestamptz' },
    driver_claimed_at: { type: 'timestamptz' },
    completed_at: { type: 'timestamptz' },
    cancelled_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', default: pgm.func('current_timestamp') },
    updated_at: { type: 'timestamptz', default: pgm.func('current_timestamp') },
    is_deleted: { type: 'boolean', default: false }
  }, { ifNotExists: true });

  pgm.createTable({ schema, name: 't_order_item' }, {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('uuid_generate_v4()') },
    order_id: { type: 'uuid', references: { schema, name: 't_order' }, notNull: true, onDelete: 'RESTRICT' },
    menu_item_id: { type: 'uuid', notNull: true }, // Logical FK
    quantity: { type: 'integer', notNull: true },
    unit_price: { type: 'numeric(15,2)', notNull: true },
    created_at: { type: 'timestamptz', default: pgm.func('current_timestamp') },
    updated_at: { type: 'timestamptz', default: pgm.func('current_timestamp') },
    is_deleted: { type: 'boolean', default: false }
  }, { ifNotExists: true });
  pgm.createTable({ schema, name: 't_order_review' }, {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('uuid_generate_v4()') },
    order_id: { type: 'uuid', references: { schema, name: 't_order' }, notNull: true, unique: true },
    restaurant_rating: { type: 'integer' }, // 1-5
    driver_rating: { type: 'integer' }, // 1-5
    food_rating: { type: 'integer' }, // 1-5
    comment: { type: 'text' },
    image_urls: { type: 'text[]' }, // Array of text
    created_at: { type: 'timestamptz', default: pgm.func('current_timestamp') },
    updated_at: { type: 'timestamptz', default: pgm.func('current_timestamp') },
    is_deleted: { type: 'boolean', default: false }
  }, { ifNotExists: true });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  const schema = 'schema_order';
  pgm.dropTable({ schema, name: 't_checkout_refund' });
  pgm.dropTable({ schema, name: 't_checkout_reconciliation' });
  pgm.dropTable({ schema, name: 't_checkout_session' });
  pgm.dropTable({ schema, name: 't_checkout_request' });
  pgm.dropTable({ schema, name: 't_checkout_attempt' });
  pgm.dropTable({ schema, name: 't_order_review' }, { ifExists: true });
  pgm.dropTable({ schema, name: 't_order_item' });
  pgm.dropTable({ schema, name: 't_order' });
};
