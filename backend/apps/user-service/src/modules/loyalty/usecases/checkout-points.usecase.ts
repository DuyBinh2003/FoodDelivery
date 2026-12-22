import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type { CheckoutPointsCommand, CheckoutPointsReceipt } from '@/common/checkout/checkout-contract.js';
import { CheckoutPointsWriteRepository } from '@/modules/loyalty/repositories/checkout-points.write.repository.js';

@Injectable()
export class CheckoutPointsUseCase {
  constructor(
    @Inject(CheckoutPointsWriteRepository)
    private readonly repository: CheckoutPointsWriteRepository,
  ) {}

  execute(command: CheckoutPointsCommand): Promise<CheckoutPointsReceipt> {
    const { action, points } = command;
    const orderId = command.order_id.toLowerCase();
    const customerId = command.customer_id.toLowerCase();
    const identity = { order_id: orderId, customer_id: customerId, points };

    return this.repository.withOrder(orderId, async (tx) => {
      const hold = await this.repository.findHold(tx, orderId);
      if (!hold) {
        if (action === 'COMMIT') {
          throw new ConflictException({
            errorCode: 'CHECKOUT_POINTS_HOLD_MISSING',
            message: 'Đơn hàng chưa có lần giữ điểm.',
          });
        }

        const walletId = action === 'HOLD' ? await this.repository.debit(tx, customerId, points) : null;
        let status: CheckoutPointsReceipt['status'] = 'RELEASED';
        if (action === 'HOLD') status = walletId ? 'HELD' : 'INSUFFICIENT';
        await this.repository.insertHold(tx, { ...identity, status, wallet_id: walletId });
        return { ...identity, status };
      }

      if (hold.customer_id !== customerId || hold.points !== points) {
        throw new ConflictException({
          errorCode: 'CHECKOUT_POINTS_ORDER_REUSED',
          message: 'Mã đơn đã gắn với một yêu cầu giữ điểm khác.',
        });
      }

      if(action==='RESTORE' && hold.status==='COMMITTED') {
        if(!hold.wallet_id)throw new Error('Missing committed points wallet');
        await this.repository.restoreCommitted(tx,hold.wallet_id,hold);
        await this.repository.updateStatus(tx,orderId,'RELEASED');
        return {...identity,status:'RELEASED'};
      }
      if (hold.status !== 'HELD' || action === 'HOLD') return { ...identity, status: hold.status };
      if (!hold.wallet_id) throw new Error('Checkout points hold is missing its wallet');

      if (action === 'COMMIT') {
        await this.repository.recordRedemption(tx, hold.wallet_id, hold);
        await this.repository.updateStatus(tx, orderId, 'COMMITTED');
        return { ...identity, status: 'COMMITTED' };
      }

      await this.repository.restore(tx, hold.wallet_id, points);
      await this.repository.updateStatus(tx, orderId, 'RELEASED');
      return { ...identity, status: 'RELEASED' };
    });
  }
}
