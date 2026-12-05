import type {
  CampaignItem,
  CreateVoucherPayload,
  ManagedVoucher,
  UpdateVoucherPayload,
} from '@/features/promotions/services/promotion-api.client';

export interface VoucherFormDialogProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'admin' | 'partner';
  initialVoucher?: ManagedVoucher | null;
  restaurantId?: string;
  campaigns?: CampaignItem[];
  onSubmit: (
    payload: CreateVoucherPayload | UpdateVoucherPayload,
    editingId?: string,
  ) => Promise<void>;
}
