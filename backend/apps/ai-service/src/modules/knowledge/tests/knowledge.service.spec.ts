/**
 * @file knowledge.service.spec.ts
 * @description Unit tests for KnowledgeService static knowledge base stats and re-embedding trigger
 * @traceability
 *   - Plan: docs/plans/platform/ai-hybrid-rag-realtime-and-embedding-upgrade.md # Section 3.1 & 4
 *   - Doc: docs/plans/platform/ai-hybrid-rag-realtime-and-embedding-upgrade.md
 *   - Use Case: Static Knowledge Management at ai-service
 *   - Scenarios: Happy Path, Edge Cases, Error / Rejection Flow
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Repository } from 'typeorm';
import { KnowledgeService } from '@/modules/knowledge/services/knowledge.service.js';
import type { KnowledgeChunkEntity } from '@/modules/knowledge/entities/knowledge-chunk.entity.js';

describe('KnowledgeService - Static Knowledge Base Management Suite', () => {
  const originalFetch = globalThis.fetch;
  let knowledgeService: KnowledgeService;
  let mockQueryBuilder: {
    select: ReturnType<typeof vi.fn>;
    addSelect: ReturnType<typeof vi.fn>;
    groupBy: ReturnType<typeof vi.fn>;
    getRawMany: ReturnType<typeof vi.fn>;
  };
  let mockChunkRepo: {
    createQueryBuilder: ReturnType<typeof vi.fn>;
  };
  let mockConfigService: {
    get: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.clearAllMocks();

    mockQueryBuilder = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn(),
    };

    mockChunkRepo = {
      createQueryBuilder: vi.fn().mockReturnValue(mockQueryBuilder),
    };

    mockConfigService = {
      get: vi.fn((key: string) => {
        if (key === 'ai.langgraphUrl') return 'http://localhost:5002';
        return undefined;
      }),
    };

    knowledgeService = new KnowledgeService(
      mockChunkRepo as unknown as Repository<KnowledgeChunkEntity>,
      mockConfigService as unknown as ConfigService,
    );
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  // ==========================================
  // 1. HAPPY PATH
  // ==========================================
  describe('Happy Path', () => {
    it('TC-HP-01: getChunkStats aggregates totalChunks and counts grouped by sourceType', async () => {
      mockQueryBuilder.getRawMany.mockResolvedValue([
        { sourceType: 'FAQ', count: '2' },
        { sourceType: 'POLICY', count: '2' },
        { sourceType: 'SYSTEM', count: '2' },
      ]);

      const stats = await knowledgeService.getChunkStats();

      expect(mockChunkRepo.createQueryBuilder).toHaveBeenCalledWith('chunk');
      expect(stats).toEqual({
        totalChunks: 6,
        bySourceType: {
          FAQ: 2,
          POLICY: 2,
          SYSTEM: 2,
        },
      });
    });

    it('TC-HP-02: triggerReembed sends POST to Python /internal/rag/embed and returns count', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'Knowledge re-embedded successfully', count: 6 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const result = await knowledgeService.triggerReembed();

      expect(globalThis.fetch).toHaveBeenCalledWith(
        'http://localhost:5002/internal/rag/embed',
        expect.objectContaining({
          method: 'POST',
        }),
      );
      expect(result).toEqual({
        message: 'Knowledge re-embedded successfully',
        count: 6,
      });
    });
  });

  // ==========================================
  // 2. EDGE CASES
  // ==========================================
  describe('Edge Cases', () => {
    it('TC-EC-01: getChunkStats returns zero totalChunks and empty map when knowledge table is empty', async () => {
      mockQueryBuilder.getRawMany.mockResolvedValue([]);

      const stats = await knowledgeService.getChunkStats();

      expect(stats).toEqual({
        totalChunks: 0,
        bySourceType: {},
      });
    });

    it('TC-EC-02: Throws descriptive error at construction when LANGGRAPH_SERVICE_URL is missing (No Hidden Fallback)', () => {
      mockConfigService.get.mockReturnValue(undefined);

      expect(
        () =>
          new KnowledgeService(
            mockChunkRepo as unknown as Repository<KnowledgeChunkEntity>,
            mockConfigService as unknown as ConfigService,
          ),
      ).toThrow('LANGGRAPH_SERVICE_URL is required in configuration.');
    });
  });

  // ==========================================
  // 3. ERROR & REJECTION FLOWS
  // ==========================================
  describe('Error & Rejection Flows', () => {
    it('TC-ER-01: Throws ServiceUnavailableException when Python embed endpoint returns HTTP 500', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('Embedding provider unavailable', { status: 500 }),
      );

      await expect(knowledgeService.triggerReembed()).rejects.toThrow(ServiceUnavailableException);
    });

    it('TC-ER-02: Throws ServiceUnavailableException when network fetch rejects during re-embed', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(knowledgeService.triggerReembed()).rejects.toThrow(ServiceUnavailableException);
    });
  });
});
