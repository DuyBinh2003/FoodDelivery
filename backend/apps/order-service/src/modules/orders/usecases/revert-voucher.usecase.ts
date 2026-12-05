import { Injectable, Logger } from '@nestjs/common';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { VoucherUsageStatus } from '@/modules/orders/enums/voucher-usage-status.enum.js';
import { UserVoucherStatus } from '@/modules/orders/enums/user-voucher-status.enum.js';

@Injectable()
export class RevertVoucherUseCase {
  private readonly logger = new Logger(RevertVoucherUseCase.name);

  constructor(private readonly voucherRepo: VoucherRepository) {}

  async execute(orderId: string): Promise<{ reverted: boolean; voucherId?: string; refundedDiscount?: number; revertedCount?: number }> {
    const usages =
      typeof this.voucherRepo.findUsagesByOrder === 'function'
        ? await this.voucherRepo.findUsagesByOrder(orderId)
        : (() => Promise.resolve([]))();

    let usageList = await usages;
    if (usageList.length === 0) {
      const single = await this.voucherRepo.findUsageByOrder(orderId);
      if (single) usageList = [single];
    }

    const activeUsages = usageList.filter((u) => u.status === VoucherUsageStatus.APPLIED);
    if (activeUsages.length === 0) {
      this.logger.debug(`[RevertVoucher] No active voucher usage found for order ${orderId}`);
      return { reverted: false };
    }

    let totalRefunded = 0;
    for (const usage of activeUsages) {
      await this.voucherRepo.revertUsage(usage.id);
      await this.voucherRepo.atomicDecrementUsedQuantity(usage.voucher_id);
      if (typeof this.voucherRepo.updateUserVoucherStatus === 'function') {
        await this.voucherRepo.updateUserVoucherStatus(
          usage.customer_id,
          usage.voucher_id,
          UserVoucherStatus.AVAILABLE,
        );
      }
      totalRefunded += Number(usage.discount_amount);
    }

    this.logger.log(
      `[RevertVoucher] Successfully reverted ${activeUsages.length} voucher(s) for cancelled order ${orderId}`,
    );

    return {
      reverted: true,
      voucherId: activeUsages[0]?.voucher_id,
      refundedDiscount: totalRefunded,
      revertedCount: activeUsages.length,
    };
  }
}
