import { HttpException, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { LoyaltyWallet } from '@/modules/loyalty/entities/loyalty-wallet.entity.js';
import { LoyaltyTransaction } from '@/modules/loyalty/entities/loyalty-transaction.entity.js';
import { MembershipTier } from '@/modules/loyalty/enums/membership-tier.enum.js';

@Injectable()
export class LoyaltyRepository {
  private readonly logger = new Logger(LoyaltyRepository.name);

  constructor(
    @InjectRepository(LoyaltyWallet)
    private readonly walletRepo: Repository<LoyaltyWallet>,
    @InjectRepository(LoyaltyTransaction)
    private readonly txRepo: Repository<LoyaltyTransaction>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async getOrCreateWallet(userId: string): Promise<LoyaltyWallet> {
    const existing = await this.walletRepo.findOne({
      where: { user_id: userId, is_deleted: false },
    });

    if (existing) {
      return existing;
    }

    const newWallet = this.walletRepo.create({
      user_id: userId,
      available_points: 0,
      lifetime_points: 0,
      tier: MembershipTier.BRONZE,
    });

    try {
      return await this.walletRepo.save(newWallet);
    } catch (error) {
      // Handle potential race condition if 2 requests create wallet simultaneously
      const retry = await this.walletRepo.findOne({
        where: { user_id: userId, is_deleted: false },
      });
      if (retry) {
        return retry;
      }
      this.logger.error(`Failed to create loyalty wallet for user: ${userId}`, { cause: error });
      throw error;
    }
  }

  async findWalletByUserId(userId: string): Promise<LoyaltyWallet | null> {
    return this.walletRepo.findOne({
      where: { user_id: userId, is_deleted: false },
    });
  }

  async withLockedWallet<T>(userId: string, work: (wallet: LoyaltyWallet, tx: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await this.dataSource.transaction('READ COMMITTED', async (tx) => {
        await tx.query(`
          INSERT INTO schema_user.m_loyalty_wallet (user_id) VALUES ($1)
          ON CONFLICT (user_id) DO NOTHING
        `, [userId]);
        const wallet = await tx.getRepository(LoyaltyWallet).findOne({
          where: { user_id: userId, is_deleted: false },
          lock: { mode: 'pessimistic_write' },
        });
        if (!wallet) throw new Error('Loyalty wallet is unavailable');
        return work(wallet, tx);
      });
    } catch (error: unknown) {
      if (!(error instanceof HttpException)) {
        this.logger.error('Loyalty wallet transaction failed', error instanceof Error ? error.message : error);
      }
      throw error;
    }
  }

  async findTransactionByIdempotencyKey(key: string, tx: EntityManager): Promise<LoyaltyTransaction | null> {
    return tx.getRepository(LoyaltyTransaction).findOne({
      where: { idempotency_key: key },
    });
  }

  async saveWallet(wallet: LoyaltyWallet, tx: EntityManager): Promise<LoyaltyWallet> {
    return tx.getRepository(LoyaltyWallet).save(wallet);
  }

  async recordTransaction(data: {
    wallet_id: string;
    user_id: string;
    transaction_type: LoyaltyTransaction['transaction_type'];
    points: number;
    balance_after: number;
    reference_type: LoyaltyTransaction['reference_type'];
    reference_id: string;
    idempotency_key: string;
    description: string;
  }, tx: EntityManager): Promise<LoyaltyTransaction> {
    const repository = tx.getRepository(LoyaltyTransaction);
    return repository.save(repository.create(data));
  }

  async getRecentTransactions(userId: string, limit: number = 20, tx?: EntityManager): Promise<LoyaltyTransaction[]> {
    const repository = tx ? tx.getRepository(LoyaltyTransaction) : this.txRepo;
    return repository.find({
      where: { user_id: userId },
      order: { created_at: 'DESC' },
      take: limit,
    });
  }

  getDataSource(): DataSource {
    return this.dataSource;
  }
}
