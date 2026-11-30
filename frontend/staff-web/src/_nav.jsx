import {
  CalendarCheck,
  Hotel,
  KeyRound,
  Receipt,
  Sparkles,
  UtensilsCrossed,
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
];
