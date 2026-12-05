import type { Metadata } from 'next';
import { PartnerPromotionsView } from '@/features/promotions/components/partner/partner-promotions-view';

export const metadata: Metadata = {
  title: 'Kênh đối tác | Quản lý Voucher & Khuyến mãi | FoodDelivery',
  description: 'Tạo mã giảm giá riêng cho nhà hàng và đăng ký tham gia các chiến dịch đồng tài trợ toàn sàn.',
};

export default function PartnerPromotionsPage() {
  return (
    <div className="min-h-screen bg-background text-foreground pb-16">
      <PartnerPromotionsView />
    </div>
  );
}
