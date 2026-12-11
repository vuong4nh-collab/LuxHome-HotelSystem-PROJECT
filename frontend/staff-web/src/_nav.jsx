import {
  Briefcase,
  ChartNoAxesCombined,
  CalendarCheck,
  Compass,
  Hotel,
  KeyRound,
  Receipt,
  Sparkles,
  UtensilsCrossed,
  Users,
} from 'lucide-react';

export const navItems = [
  {
    type: 'title',
    name: 'HOTEL MANAGEMENT',
  },
  {
    type: 'item',
    name: 'Sơ Đồ Phòng',
    id: 'rooms',
    icon: Hotel,
  },
  {
    type: 'item',
    name: 'Đặt Phòng',
    id: 'bookings',
    icon: CalendarCheck,
  },
  {
    type: 'item',
    name: 'Check-in / Check-out',
    id: 'checkin',
    icon: KeyRound,
  },
  {
    type: 'item',
    name: 'Buồng Phòng',
    id: 'housekeeping',
    icon: Sparkles,
  },
  {
    type: 'item',
    name: 'Order Dịch Vụ',
    id: 'services',
    icon: UtensilsCrossed,
  },
  {
    type: 'item',
    name: 'Hóa Đơn & Báo Cáo',
    id: 'invoices',
    icon: Receipt,
  },
  {
    type: 'title',
    name: 'ĐỐI TÁC NGOÀI',
  },
  {
    type: 'item',
    name: 'Yêu Cầu Tour & Xe',
    id: 'service-requests',
    icon: Compass,
  },
  {
    type: 'item',
    name: 'Đối Tác & Dịch Vụ',
    id: 'partners-services',
    icon: Briefcase,
    adminOnly: true,
  },
  {
    type: 'title',
    name: 'QUẢN TRỊ',
    adminOnly: true,
  },
  {
    type: 'item',
    name: 'Dashboard thống kê',
    id: 'dashboard',
    icon: ChartNoAxesCombined,
    adminOnly: true,
  },
  {
    type: 'item',
    name: 'Nhân viên, giá & nhật ký',
    id: 'admin',
    icon: Users,
    adminOnly: true,
  },
];
