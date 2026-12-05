import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, OneToMany, OneToOne } from 'typeorm';
import type { Relation } from 'typeorm';
import type { OrderItem } from '@/modules/orders/entities/order-item.entity.js';
import type { OrderReview } from '@/modules/orders/entities/order-review.entity.js';

export enum OrderStatus {
  PENDING = 'PENDING',
  ACCEPTED = 'ACCEPTED',
  COOKING = 'COOKING',
  READY_FOR_PICKUP = 'READY_FOR_PICKUP',
  DELIVERING = 'DELIVERING',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export interface AppliedVoucherSnapshot {
  voucher_id: string;
  code: string;
  name: string;
  category: string;
  sponsor_type: string;
  discount_amount: number;
  platform_funded: number;
  merchant_funded: number;
  partner_funded: number;
}

@Entity('t_order', { schema: 'schema_order' })
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  customer_id: string;

  @Column({ type: 'uuid' })
  restaurant_id: string;

  @Column({ type: 'uuid', nullable: true })
  driver_id: string;

  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  subtotal: number;

  @Column({ type: 'numeric', precision: 15, scale: 2, default: 15000 })
  delivery_fee: number;

  @Column({ type: 'numeric', precision: 15, scale: 2 })
  total_amount: number;

  @Column({ type: 'integer', default: 0 })
  points_used: number;

  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  points_discount: number;

  @Column({ type: 'integer', default: 0 })
  points_earned: number;

  @Column({ type: 'uuid', nullable: true })
  voucher_id: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  voucher_code: string | null;

  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  voucher_discount: number;

  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  food_discount: number;

  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  shipping_discount: number;

  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  platform_voucher_discount: number;

  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  merchant_voucher_discount: number;

  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  partner_voucher_discount: number;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  applied_vouchers: AppliedVoucherSnapshot[];

  @Column({ type: 'varchar', length: 50, default: OrderStatus.PENDING })
  status: OrderStatus;

  @Column({ type: 'text' })
  delivery_address: string;

  @Column({ type: 'numeric', precision: 10, scale: 8, nullable: true })
  delivery_lat: number | null;

  @Column({ type: 'numeric', precision: 11, scale: 8, nullable: true })
  delivery_lng: number | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  recipient_name: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  recipient_phone: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  estimated_delivery_time: Date | null;

  @Column({ type: 'varchar', length: 50, default: 'CASH' })
  payment_method: string;

  @Column({ type: 'timestamptz', nullable: true })
  cooking_at: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  ready_at: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  driver_claimed_at: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  completed_at: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelled_at: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;

  @Column({ type: 'boolean', default: false })
  is_deleted: boolean;

  @OneToMany('OrderItem', 'order')
  items: Relation<OrderItem[]>;

  @OneToOne('OrderReview', 'order')
  review: Relation<OrderReview>;
}
