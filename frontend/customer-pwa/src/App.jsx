import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Home, ClipboardList, KeyRound, UserRound, LogOut, CalendarDays, MapPin, Search, ArrowRight, ArrowLeft, Users, Minus, Plus, Tag, ShoppingBag, AlertCircle, RefreshCw, Hotel, Map, CarFront, Sparkles, ShieldCheck, Headphones, BadgePercent, Mail, Phone, Clock, Wifi, Tv, Wind, Coffee, Waves, Dumbbell, Bath, Eye, Utensils, Car, BedDouble, CheckCircle2, ExternalLink } from 'lucide-react';
import api from './api';
import ConciergeChat from './components/ConciergeChat.jsx';
import BookingFlow from './components/BookingFlow.jsx';
import TripCartDrawer from './components/TripCartDrawer.jsx';
import UnifiedCheckoutModal from './components/UnifiedCheckoutModal.jsx';
import OrdersTab from './components/OrdersTab.jsx';
import AccountTab from './components/AccountTab.jsx';
import TourSection from './components/TourSection.jsx';
import CarSection from './components/CarSection.jsx';
import AccessibleDialog from './components/AccessibleDialog.jsx';
import PaymentResultView from './components/PaymentResultView.jsx';

const USER_STORAGE_KEY = 'luxstay_customer_user';

const getDateInputValue = (offsetDays = 0, fromDate = new Date()) => {
  const date = new Date(fromDate);
  date.setDate(date.getDate() + offsetDays);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

const formatDateInput = (value) => {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const FALLBACK_DESTINATIONS = [
  { id: 1, name: 'Phú Quốc', slug: 'phu-quoc', locations: [
    { id: 1, name: 'Bãi Dài', slug: 'bai-dai' },
    { id: 2, name: 'Dương Đông', slug: 'duong-dong' },
    { id: 3, name: 'Ông Lang', slug: 'ong-lang' },
    { id: 4, name: 'Gành Dầu', slug: 'ganh-dau' },
    { id: 5, name: 'An Thới', slug: 'an-thoi' },
  ] },
  { id: 2, name: 'Nha Trang', slug: 'nha-trang', locations: [
    { id: 6, name: 'Trung tâm Nha Trang', slug: 'trung-tam-nha-trang' },
    { id: 7, name: 'Bãi biển Trần Phú', slug: 'tran-phu' },
    { id: 8, name: 'Hòn Tre', slug: 'hon-tre' },
    { id: 9, name: 'Vĩnh Hải', slug: 'vinh-hai' },
  ] },
  { id: 3, name: 'Đà Nẵng', slug: 'da-nang', locations: [
    { id: 10, name: 'Mỹ Khê', slug: 'my-khe' },
    { id: 11, name: 'An Thượng', slug: 'an-thuong' },
    { id: 12, name: 'Sơn Trà', slug: 'son-tra' },
    { id: 13, name: 'Bà Nà Hills', slug: 'ba-na-hills' },
  ] },
  { id: 4, name: 'Hà Nội', slug: 'ha-noi', locations: [
    { id: 14, name: 'Hoàn Kiếm', slug: 'hoan-kiem' },
    { id: 15, name: 'Ba Đình', slug: 'ba-dinh' },
    { id: 16, name: 'Tây Hồ', slug: 'tay-ho' },
    { id: 17, name: 'Cầu Giấy', slug: 'cau-giay' },
  ] },
  { id: 5, name: 'TP.HCM', slug: 'ho-chi-minh', locations: [
    { id: 18, name: 'Quận 1', slug: 'quan-1' },
    { id: 19, name: 'Thảo Điền', slug: 'thao-dien' },
    { id: 20, name: 'Phú Nhuận', slug: 'phu-nhuan' },
    { id: 21, name: 'Quận 7', slug: 'quan-7' },
  ] },
];

const POPULAR_DESTINATIONS = [
  {
    name: 'Hà Nội',
    slug: 'ha-noi',
    image: 'https://images.unsplash.com/photo-1509030450996-dd1a26dda07a?auto=format&fit=crop&w=640&q=80',
  },
  {
    name: 'Đà Nẵng',
    slug: 'da-nang',
    image: 'https://images.unsplash.com/photo-1559592413-7cec4d0cae2b?auto=format&fit=crop&w=640&q=80',
  },
  {
    name: 'Phú Quốc',
    slug: 'phu-quoc',
    image: 'https://images.unsplash.com/photo-1510414842594-a61c69b5ae57?auto=format&fit=crop&w=640&q=80',
  },
  {
    name: 'Đà Lạt',
    slug: 'da-lat',
    image: 'https://images.unsplash.com/photo-1570168007204-dfb528c6958f?auto=format&fit=crop&w=640&q=80',
  },
];

const normalizePlace = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd')
  .replace(/Đ/g, 'D')
  .trim()
  .toLocaleLowerCase('vi');

function AuthRequiredScreen({ title, description, onLoginRequest }) {
  return (
    <section className="auth-required-screen">
      <span className="auth-required-icon" aria-hidden="true">
        <KeyRound size={28} strokeWidth={1.75} />
      </span>
      <h2>{title}</h2>
      <p>{description}</p>
      <button type="button" className="auth-submit" onClick={onLoginRequest}>
        Đăng nhập để tiếp tục
      </button>
    </section>
  );
}

function DestinationOptions({
  filteredDestinationGroups,
  matchingHotels,
  normalizedDestinationSearch,
  onSelectDestination,
  desktop = false,
}) {
  return (
    <div className={`destination-picker-list${desktop ? ' desktop-destination-list' : ''}`}>
      <p className="destination-picker-kicker">
        {normalizedDestinationSearch ? 'ĐỊA ĐIỂM VÀ KHU VỰC' : 'ĐỊA ĐIỂM NỔI TIẾNG'}
      </p>
      <div className="destination-groups-grid">
        {filteredDestinationGroups.map((destination) => (
          <section className="destination-picker-group" key={destination.id}>
            <button
              type="button"
              className="destination-city-option"
              data-destination-option
              onClick={() => onSelectDestination({
                label: destination.name,
                city: destination.name,
                citySlug: destination.slug,
              })}
            >
              <MapPin size={17} aria-hidden="true" />
              <span>{destination.name}</span>
            </button>
            {destination.locations.length > 0 && (
              <div className="destination-area-options">
                {destination.locations.map((area) => (
                  <button
                    type="button"
                    key={area.id}
                    data-destination-option
                    onClick={() => onSelectDestination({
                      label: `${area.name}, ${destination.name}`,
                      city: destination.name,
                      citySlug: destination.slug,
                      locationSlug: area.slug,
                    })}
                  >
                    {area.name}
                  </button>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>

      {matchingHotels.length > 0 && (
        <section className="destination-hotel-suggestions">
          <p className="destination-picker-kicker">KHÁCH SẠN PHÙ HỢP</p>
          {matchingHotels.map((hotel) => (
            <button
              type="button"
              className="destination-hotel-option"
              key={hotel.id}
              data-destination-option
              onClick={() => onSelectDestination({ label: hotel.name, city: hotel.city, hotelId: hotel.id })}
            >
              <span className="destination-hotel-icon">⌂</span>
              <span><strong>{hotel.name}</strong><small>{hotel.city}{hotel.address ? ` · ${hotel.address}` : ''}</small></span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          ))}
        </section>
      )}

      {normalizedDestinationSearch && filteredDestinationGroups.length === 0 && matchingHotels.length === 0 && (
        <p className="destination-no-results">Không tìm thấy, thử điểm đến khác.</p>
      )}
    </div>
  );
}

const getAmenityIcon = (label) => {
  const key = normalizePlace(label);
  if (/wifi|wi-fi|internet/.test(key)) return Wifi;
  if (/tv|tivi|television/.test(key)) return Tv;
  if (/dieu hoa|aircon|air condition|ac\b/.test(key)) return Wind;
  if (/an sang|breakfast|buffet|nha hang|restaurant|kitchen|bep/.test(key)) return Utensils;
  if (/minibar|coffee|ca phe|tra/.test(key)) return Coffee;
  if (/pool|ho boi|beach|bien/.test(key)) return Waves;
  if (/gym|fitness|the duc/.test(key)) return Dumbbell;
  if (/bathtub|bon tam|jacuzzi|hotwater|nuoc nong/.test(key)) return Bath;
  if (/view|huong|garden|vuon|river|song|ocean/.test(key)) return Eye;
  if (/xe|parking|car|san bay|airport/.test(key)) return Car;
  if (/living|phong khach|bed|giuong/.test(key)) return BedDouble;
  return CheckCircle2;
};

const formatAmenityLabel = (raw) => {
  const map = {
    WiFi: 'Wi-Fi miễn phí',
    'Wi-Fi': 'Wi-Fi miễn phí',
    TV: 'TV',
    SmartTV: 'Smart TV',
    AirCon: 'Điều hòa',
    HotWater: 'Nước nóng',
    Minibar: 'Minibar',
    Bathtub: 'Bồn tắm',
    Jacuzzi: 'Jacuzzi',
    CityView: 'View thành phố',
    PanoramaView: 'View toàn cảnh',
    LivingRoom: 'Phòng khách riêng',
    KitchenBar: 'Quầy bếp mini',
    Kitchen: 'Bếp riêng',
    PrivateGym: 'Phòng gym riêng',
    Butler: 'Quản gia riêng',
    Breakfast: 'Bữa sáng',
    Pool: 'Hồ bơi',
    Gym: 'Phòng gym',
    'Old Quarter View': 'View phố cổ',
    'Ocean View': 'View biển',
    'River View': 'View sông',
    'Private Garden': 'Sân vườn riêng',
    'Private Beach': 'Bãi biển riêng',
  };
  return map[String(raw || '').trim()] || String(raw || '').trim();
};

const mapAvailableRoom = (room) => {
  const roomType = room.roomType || {};
  let amenities = [];
  try {
    amenities = Array.isArray(roomType.amenities)
      ? roomType.amenities
      : JSON.parse(roomType.amenities || '[]');
  } catch {
    amenities = [];
  }

  return {
    id: room.id,
    hotel_branch_id: room.hotel_branch_id,
    name: `${roomType.name || 'Phòng'} ${room.room_number}`,
    category: roomType.name || 'Standard',
    price: Number(roomType.base_price || room.price || 0),
    image: room.image_url || roomType.image_url || 'https://images.unsplash.com/photo-1566665797739-1674de7a421a?auto=format&fit=crop&w=1000&q=85',
    amenities: amenities.length ? amenities.slice(0, 4) : ['Wi-Fi', 'View', 'Air Conditioning'],
    allAmenities: amenities,
    maxGuests: Number(roomType.max_guests || 0),
    roomTypeDescription: roomType.description || room.description || '',
    rating: 4.8,
    roomNumber: room.room_number,
    floor: room.floor,
  };
};

export default function App() {
  const [user, setUser] = useState(null);
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  const [authMode, setAuthMode] = useState('login');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authForm, setAuthForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    otp: '',
  });
  const [otpSent, setOtpSent] = useState(false);
  const [otpNotice, setOtpNotice] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [activeTab, setActiveTab] = useState(() =>
    window.location.pathname === '/payment/result' ? 'payment-result' : 'explore'
  );
  const [paymentResultRef] = useState(() =>
    new URLSearchParams(window.location.search).get('ref') || ''
  );
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);
  const [waitingServiceWorker, setWaitingServiceWorker] = useState(null);
  const [applyingServiceWorkerUpdate, setApplyingServiceWorkerUpdate] = useState(false);
  const waitingServiceWorkerRef = useRef(null);
  const applyingServiceWorkerUpdateRef = useRef(false);
  const [upcomingHotelBookingId, setUpcomingHotelBookingId] = useState(null);
  const [upcomingHotelBooking, setUpcomingHotelBooking] = useState(null);
  const [conciergeOpen, setConciergeOpen] = useState(false);
  const [homeNotice, setHomeNotice] = useState('');
  const [showBookingModal, setShowBookingModal] = useState(null);
  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [hotelDestination, setHotelDestination] = useState('');
  const [selectedDestinationCity, setSelectedDestinationCity] = useState('');
  const [selectedDestinationCitySlug, setSelectedDestinationCitySlug] = useState('');
  const [selectedDestinationLocationSlug, setSelectedDestinationLocationSlug] = useState('');
  const [selectedHotelId, setSelectedHotelId] = useState('');
  const [destinationPickerOpen, setDestinationPickerOpen] = useState(false);
  const [destinationSearch, setDestinationSearch] = useState('');
  const destinationPickerRef = useRef(null);
  const [destinationGroups, setDestinationGroups] = useState(FALLBACK_DESTINATIONS);
  const [hotelDirectory, setHotelDirectory] = useState([]);
  const [hotelResults, setHotelResults] = useState([]);
  const [featuredHotels, setFeaturedHotels] = useState([]);
  const [featuredHotelsLoading, setFeaturedHotelsLoading] = useState(false);
  const [featuredHotelsError, setFeaturedHotelsError] = useState('');
  const [featuredHotelsAttempt, setFeaturedHotelsAttempt] = useState(0);
  const [selectedHotel, setSelectedHotel] = useState(null);
  const [hotelsLoading, setHotelsLoading] = useState(false);
  const [hotelSearchError, setHotelSearchError] = useState('');
  const [hotelSearchAttempt, setHotelSearchAttempt] = useState(0);
  const [hotelRoomAvailabilityError, setHotelRoomAvailabilityError] = useState('');
  const [hotelFilterOpen, setHotelFilterOpen] = useState(false);
  const [minimumStars, setMinimumStars] = useState(0);
  const [maximumPrice, setMaximumPrice] = useState(10000000);
  const [mapOpen, setMapOpen] = useState(false);
  const [hotelGuestCounts, setHotelGuestCounts] = useState({ rooms: 1, adults: 2, children: 0, infants: 0 });
  const [guestExpanded, setGuestExpanded] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  const [promoExpanded, setPromoExpanded] = useState(false);
  const [availableRooms, setAvailableRooms] = useState([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [roomsError, setRoomsError] = useState('');

  const [bookingForm, setBookingForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    checkIn: getDateInputValue(1),
    checkOut: getDateInputValue(3),
    guests: 2
  });

  const formatCurrency = (value) =>
    Number(value || 0).toLocaleString('vi-VN', { maximumFractionDigits: 0 }) + ' đ';

  useEffect(() => {
    const mediaQuery = window.matchMedia('(min-width: 1024px)');
    const updateDesktop = (event) => setIsDesktop(event.matches);
    mediaQuery.addEventListener('change', updateDesktop);
    return () => mediaQuery.removeEventListener('change', updateDesktop);
  }, []);

  useEffect(() => {
    if (!isDesktop || !destinationPickerOpen) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!destinationPickerRef.current?.contains(event.target)) {
        setDestinationPickerOpen(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setDestinationPickerOpen(false);
        destinationPickerRef.current?.querySelector('.desktop-destination-input')?.focus();
      }
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [destinationPickerOpen, isDesktop]);

  const refreshBranchOptions = async () => {
    try {
      const { data } = await api.get('/hotels/branches');
      const list = data?.data || [];
      setBranches(list);
      const hotels = [...new Map(list.filter((branch) => branch.hotel?.id)
        .map((branch) => [String(branch.hotel.id), branch.hotel])).values()];
      setHotelDirectory(hotels);
    } catch (error) {
      console.error('Failed to load branches', error);
    }
  };

  const loadAvailableRooms = async (branchId = selectedBranchId, checkIn = bookingForm.checkIn, checkOut = bookingForm.checkOut, guests = bookingForm.guests) => {
    if (!checkIn || !checkOut) return;

    setRoomsLoading(true);
    setRoomsError('');

    try {
      const params = {
        checkin_date: checkIn,
        checkout_date: checkOut,
        num_guests: guests,
      };

      if (branchId) params.hotel_branch_id = branchId;

      const { data } = await api.get('/rooms/available', { params });
      const rooms = (data?.data || []).map(mapAvailableRoom);

      setAvailableRooms(rooms);
    } catch (error) {
      console.error('Failed to load rooms', error);
      setAvailableRooms([]);
      setRoomsError(error.response?.data?.message || 'Không thể tải danh sách phòng cho ngày đã chọn.');
    } finally {
      setRoomsLoading(false);
    }
  };

  const fetchAvailableRoomsForBranch = async (branchId) => {
    const params = {
      checkin_date: bookingForm.checkIn,
      checkout_date: bookingForm.checkOut,
      num_guests: Math.max(1, hotelGuestCounts.adults + hotelGuestCounts.children),
      hotel_branch_id: branchId,
    };
    const { data } = await api.get('/rooms/available', { params });
    if (!Array.isArray(data?.data)) {
      throw new Error('Dữ liệu phòng trả về không hợp lệ.');
    }
    return data.data.map(mapAvailableRoom);
  };

  const persistAuth = (userData) => {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(userData));
    setUser(userData);
  };

  const ensureCustomerProfile = async (userData) => {
    try {
      const { data } = await api.get('/auth/me');
      const profile = data?.data?.customerProfile;

      if (profile?.id) {
        const mergedUser = { ...userData, customerId: profile.id };
        persistAuth(mergedUser);
        return profile.id;
      }

      const payload = {
        full_name: userData.full_name || userData.name || userData.email,
        email: userData.email,
        phone: userData.phone || '',
        address: '',
        id_type: 'CCCD',
        id_number: `TMP-${Date.now()}`,
        nationality: 'Vietnamese',
      };

      const createRes = await api.post('/customers', payload);
      const createdCustomerId = createRes?.data?.data?.id;
      if (!createdCustomerId) return null;

      const mergedUser = { ...userData, customerId: createdCustomerId };
      persistAuth(mergedUser);
      return createdCustomerId;
    } catch (error) {
      console.error('Unable to ensure customer profile', error);
      return null;
    }
  };

  const clearAuth = () => {
    localStorage.removeItem(USER_STORAGE_KEY);
    setUser(null);
    setAuthMode('login');
    setAuthForm({
      full_name: '',
      email: '',
      phone: '',
      password: '',
      confirmPassword: '',
    });
    setAuthError('');
  };

  useEffect(() => {
    const handleUnauthorized = () => clearAuth();
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, []);

  useEffect(() => {
    localStorage.removeItem('luxstay_customer_token');
    api.get('/auth/me')
      .then(({ data }) => {
        const me = data?.data ?? data?.user ?? null;
        if (me) {
          const normalizedUser = {
            id: me.id,
            full_name: me.full_name || me.name,
            email: me.email,
            phone: me.phone,
            role: me.role,
            customerId: me.customerProfile?.id || null,
          };
          persistAuth(normalizedUser);
        }
      })
      .catch((error) => {
        if (error.response?.status === 401) clearAuth();
      });
  }, []);

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout');
    } catch (error) {
      console.warn('Could not revoke the server session during logout:', error.message);
    } finally {
      clearAuth();
    }
  };

  useEffect(() => {
    if (isDesktop && activeTab === 'hotel') {
      setActiveTab('explore');
    }
  }, [isDesktop, activeTab]);

  useEffect(() => {
    if (activeTab === 'hotel' || (isDesktop && activeTab === 'explore')) {
      refreshBranchOptions();
      api.get('/hotels/cities')
        .then(({ data }) => {
          const cities = data?.data || [];
          setDestinationGroups(cities.length ? cities : FALLBACK_DESTINATIONS);
        })
        .catch((error) => {
          console.error('Failed to load destinations', error);
          setDestinationGroups(FALLBACK_DESTINATIONS);
        });
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'hotel-results') return;
    let isCurrentSearch = true;

    const searchHotels = async () => {
      setHotelsLoading(true);
      setHotelSearchError('');
      setHotelRoomAvailabilityError('');
      setHotelResults([]);

      try {
        const params = {
          city: selectedDestinationCitySlug || undefined,
          location: selectedDestinationLocationSlug || undefined,
          checkIn: bookingForm.checkIn,
          checkOut: bookingForm.checkOut,
          guests: Math.max(1, hotelGuestCounts.adults + hotelGuestCounts.children),
          hotelId: selectedHotelId || undefined,
        };
        const { data } = await api.get('/hotels/search', { params });
        if (!Array.isArray(data?.data)) {
          throw new Error('Dữ liệu khách sạn trả về không hợp lệ.');
        }
        let hotels = data.data;
        if (selectedHotelId) hotels = hotels.filter((hotel) => String(hotel.id) === selectedHotelId);
        hotels = hotels.filter((hotel) => !hotel.status || hotel.status === 'Active');

        let roomAvailabilityFailed = false;
        const results = await Promise.all(hotels.map(async (hotel) => {
          const hotelBranches = (hotel.branches || branches.filter((branch) => String(branch.hotel_id) === String(hotel.id)))
            .filter((branch) => !selectedDestinationCity || normalizePlace(branch.city) === normalizePlace(selectedDestinationCity));
          const branchResults = await Promise.all(hotelBranches.map(async (branch) => {
            try {
              return { branch, rooms: await fetchAvailableRoomsForBranch(branch.id) };
            } catch {
              roomAvailabilityFailed = true;
              return { branch, rooms: [] };
            }
          }));
          const rooms = branchResults.flatMap(({ branch, rooms: branchRooms }) => branchRooms.map((room) => ({
            ...room,
            hotel_branch_id: room.hotel_branch_id || branch.id,
          })));
          const prices = rooms.map((room) => room.price).filter((price) => price > 0);
          const firstBranch = hotelBranches[0];

          return {
            ...hotel,
            branches: hotelBranches,
            rooms,
            startingPrice: prices.length ? Math.min(...prices) : 0,
            heroImage: hotel.image_url || rooms[0]?.image || 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=85',
            displayAddress: hotel.address || firstBranch?.address || hotel.city,
            rating: Number(hotel.average_rating || hotel.star_rating || 0),
            reviewCount: Number(hotel.review_count || hotel.rating_count || 0),
            latitude: firstBranch?.latitude,
            longitude: firstBranch?.longitude,
          };
        }));

        if (isCurrentSearch) {
          setHotelResults(results);
          if (roomAvailabilityFailed) {
            setHotelRoomAvailabilityError('Không thể tải tình trạng phòng của một số khách sạn. Hãy thử tải lại để kiểm tra phòng còn trống.');
          }
        }
      } catch (error) {
        if (isCurrentSearch) {
          setHotelResults([]);
          setHotelSearchError(error.response?.data?.message || error.message || 'Không thể tải danh sách khách sạn lúc này.');
        }
      } finally {
        if (isCurrentSearch) setHotelsLoading(false);
      }
    };

    searchHotels();
    return () => { isCurrentSearch = false; };
  }, [activeTab, hotelSearchAttempt, selectedDestinationCity, selectedDestinationCitySlug, selectedDestinationLocationSlug, selectedHotelId, bookingForm.checkIn, bookingForm.checkOut, hotelGuestCounts.adults, hotelGuestCounts.children]);

  useEffect(() => {
    if (activeTab !== 'explore') return undefined;
    let isCurrentRequest = true;

    const loadFeaturedHotels = async () => {
      setFeaturedHotelsLoading(true);
      setFeaturedHotelsError('');

      try {
        const guests = Math.max(1, hotelGuestCounts.adults + hotelGuestCounts.children);
        const [{ data: hotelResponse }, { data: roomResponse }] = await Promise.all([
          api.get('/hotels/search', {
            params: {
              checkIn: bookingForm.checkIn,
              checkOut: bookingForm.checkOut,
              guests,
            },
          }),
          api.get('/rooms/available', {
            params: {
              checkin_date: bookingForm.checkIn,
              checkout_date: bookingForm.checkOut,
              num_guests: guests,
            },
          }),
        ]);

        if (!Array.isArray(hotelResponse?.data) || !Array.isArray(roomResponse?.data)) {
          throw new Error('Dữ liệu khách sạn trả về không hợp lệ.');
        }

        const rooms = roomResponse.data.map(mapAvailableRoom);
        const results = hotelResponse.data.map((hotel) => {
          const branches = hotel.branches || [];
          const branchIds = new Set(branches.map((branch) => String(branch.id)));
          const availableRooms = rooms.filter((room) => branchIds.has(String(room.hotel_branch_id)));
          const prices = availableRooms.map((room) => room.price).filter((price) => price > 0);

          return {
            ...hotel,
            branches,
            rooms: availableRooms,
            startingPrice: prices.length ? Math.min(...prices) : 0,
            heroImage: hotel.image_url || availableRooms[0]?.image || 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1000&q=80',
            displayAddress: hotel.address || branches[0]?.address || hotel.city,
            reviewCount: Number(hotel.review_count || hotel.rating_count || 0),
            latitude: branches[0]?.latitude,
            longitude: branches[0]?.longitude,
          };
        }).filter((hotel) => hotel.rooms.length > 0)
          .sort((a, b) => Number(b.average_rating || b.star_rating || 0) - Number(a.average_rating || a.star_rating || 0))
          .slice(0, 6);

        if (isCurrentRequest) setFeaturedHotels(results);
      } catch (error) {
        if (isCurrentRequest) {
          setFeaturedHotels([]);
          setFeaturedHotelsError(error.response?.data?.message || error.message || 'Không thể tải gợi ý khách sạn lúc này.');
        }
      } finally {
        if (isCurrentRequest) setFeaturedHotelsLoading(false);
      }
    };

    loadFeaturedHotels();
    return () => { isCurrentRequest = false; };
  }, [activeTab, bookingForm.checkIn, bookingForm.checkOut, featuredHotelsAttempt, hotelGuestCounts.adults, hotelGuestCounts.children]);

  useEffect(() => {
    if (!user) return;

    setBookingForm((prev) => ({
      ...prev,
      fullName: prev.fullName || user.full_name || '',
      phone: prev.phone || user.phone || '',
      email: prev.email || user.email || '',
    }));
  }, [user]);

  useEffect(() => {
    if (!user) {
      setUpcomingHotelBooking(null);
      setUpcomingHotelBookingId(null);
      return;
    }

    let active = true;
    api.get('/bookings/my')
      .then(({ data }) => {
        if (!active) return;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const end = new Date(today);
        end.setDate(end.getDate() + 7);
        const booking = (data?.data || [])
          .filter((item) => ['Confirmed', 'PreCheckedIn', 'CheckedIn'].includes(item.status))
          .filter((item) => {
            const checkIn = new Date(`${item.checkin_date}T00:00:00`);
            return !Number.isNaN(checkIn.getTime()) && checkIn >= today && checkIn <= end;
          })
          .sort((a, b) => String(a.checkin_date).localeCompare(String(b.checkin_date)))[0];
        setUpcomingHotelBooking(booking || null);
        setUpcomingHotelBookingId(booking?.id || null);
      })
      .catch(() => {
        if (active) {
          setUpcomingHotelBooking(null);
          setUpcomingHotelBookingId(null);
        }
      });

    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    if (!homeNotice) return undefined;
    const timeout = window.setTimeout(() => setHomeNotice(''), 3200);
    return () => window.clearTimeout(timeout);
  }, [homeNotice]);

  const [myBookings, setMyBookings] = useState([]);
  const [tripItems, setTripItems] = useState([]);
  const [tripCartOpen, setTripCartOpen] = useState(false);
  const [tripCheckoutOpen, setTripCheckoutOpen] = useState(false);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;

    let isActive = true;
    let registration;

    const handleControllerChange = () => {
      if (applyingServiceWorkerUpdateRef.current) window.location.reload();
    };

    const handleUpdateFound = () => {
      const installingWorker = registration?.installing;
      if (!installingWorker) return;

      installingWorker.addEventListener('statechange', () => {
        if (isActive && installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
          const waitingWorker = registration.waiting || installingWorker;
          waitingServiceWorkerRef.current = waitingWorker;
          setWaitingServiceWorker(waitingWorker);
        }
      });
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    navigator.serviceWorker.register('/sw.js')
      .then((serviceWorkerRegistration) => {
        if (!isActive) return;
        registration = serviceWorkerRegistration;
        if (registration.waiting && navigator.serviceWorker.controller) {
          waitingServiceWorkerRef.current = registration.waiting;
          setWaitingServiceWorker(registration.waiting);
        }
        registration.addEventListener('updatefound', handleUpdateFound);
      })
      .catch((error) => console.error('PWA ServiceWorker registration failed:', error));

    const applyUpdate = () => {
      if (!waitingServiceWorkerRef.current) return;
      applyingServiceWorkerUpdateRef.current = true;
      setApplyingServiceWorkerUpdate(true);
      waitingServiceWorkerRef.current.postMessage({ type: 'SKIP_WAITING' });
    };

    window.addEventListener('pwa-apply-update', applyUpdate);
    return () => {
      isActive = false;
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      registration?.removeEventListener('updatefound', handleUpdateFound);
      window.removeEventListener('pwa-apply-update', applyUpdate);
    };
  }, []);

  const handleAddTripItem = (item, mode = 'add') => {
    setTripItems((prev) => [...prev, item]);
    const itemLabel = item.type === 'tour' ? 'Tour du lịch' : item.type === 'car' ? 'Thuê xe' : 'Dịch vụ';
    if (mode === 'checkout') {
      setTripCartOpen(false);
      setTripCheckoutOpen(true);
      return;
    }

    setHomeNotice(`${itemLabel} đã được thêm vào chuyến đi.`);
  };

  const handleAuthSubmit = async (event) => {
    event.preventDefault();
    setAuthError('');
    setOtpNotice('');

    if (authMode === 'otp') {
      setAuthLoading(true);
      try {
        if (!otpSent) {
          const { data } = await api.post('/auth/otp/request', {
            email: authForm.email.trim(),
          });
          setOtpSent(true);
          setOtpNotice(data?.message || 'Mã OTP 6 số đã được gửi tới email của bạn.');
        } else {
          const { data } = await api.post('/auth/otp/verify', {
            email: authForm.email.trim(),
            otp: authForm.otp.trim(),
          });
          const authUser = data?.data?.user;
          if (!authUser?.id) throw new Error('Phản hồi xác thực OTP không hợp lệ.');
          persistAuth(authUser);
          setAuthModalOpen(false);
          setOtpSent(false);
          setOtpNotice('');
          setAuthForm({
            full_name: '',
            email: '',
            phone: '',
            password: '',
            confirmPassword: '',
            otp: '',
          });
        }
      } catch (error) {
        setAuthError(error.response?.data?.message || error.message || 'Xác thực OTP không thành công.');
      } finally {
        setAuthLoading(false);
      }
      return;
    }

    if (authMode === 'register' && authForm.password !== authForm.confirmPassword) {
      setAuthError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setAuthLoading(true);

    try {
      const payload = authMode === 'register'
        ? {
            full_name: authForm.full_name.trim(),
            email: authForm.email.trim(),
            phone: authForm.phone.trim(),
            password: authForm.password,
          }
        : {
            email: authForm.email.trim(),
            password: authForm.password,
          };

      const { data } = await api.post(`/auth/${authMode === 'register' ? 'register' : 'login'}`, payload);
      const responseData = data?.data ?? data ?? {};
      const authUser = responseData.user ?? {
        id: responseData.id,
        full_name: responseData.full_name,
        email: responseData.email,
        phone: responseData.phone,
        role: responseData.role,
      };

      if (!authUser?.id) {
        throw new Error('Phản hồi xác thực không hợp lệ.');
      }

      persistAuth(authUser);
      setAuthModalOpen(false);
      setAuthForm({
        full_name: '',
        email: '',
        phone: '',
        password: '',
        confirmPassword: '',
        otp: '',
      });
    } catch (error) {
      setAuthError(error.response?.data?.message || error.message || 'Đăng nhập không thành công.');
    } finally {
      setAuthLoading(false);
    }
  };

  const categoryGridItems = [
    { id: 'hotel', label: 'Khách sạn', icon: Hotel },
    { id: 'tour', label: 'Tour du lịch', icon: Map },
    { id: 'car', label: 'Thuê xe', icon: CarFront },
    { id: 'services', label: 'Dịch vụ khác', icon: Sparkles },
  ];

  const visibleCategoryGridItems = isDesktop
    ? categoryGridItems.filter((item) => item.id !== 'hotel')
    : categoryGridItems;

  const handlePopularDestination = (destination) => {
    selectDestination({
      label: destination.name,
      city: destination.name,
      citySlug: destination.slug,
    });
    setActiveTab(isDesktop ? 'hotel-results' : 'hotel');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToRooms = () => {
    if (isDesktop) {
      if (activeTab !== 'explore') {
        setActiveTab('explore');
      }
      window.setTimeout(() => {
        document.querySelector('.home-search-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        destinationPickerRef.current?.querySelector('.desktop-destination-input')?.focus();
      }, 0);
      return;
    }
    if (activeTab !== 'hotel') {
      setActiveTab('hotel');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    document.getElementById('hotel-search')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleCategoryClick = (categoryId) => {
    if (categoryId === 'hotel') {
      setActiveTab('hotel');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (categoryId === 'tour') {
      setActiveTab('tour');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (categoryId === 'car') {
      setActiveTab('car');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (categoryId === 'services') {
      setConciergeOpen(true);
      return;
    }

    setHomeNotice('Dịch vụ này đang được chuẩn bị.');
  };

  const openDestinationPicker = () => {
    setDestinationSearch('');
    setDestinationPickerOpen(true);
  };

  const selectDestination = ({ label, city, citySlug, locationSlug, hotelId }) => {
    const normalizedCity = normalizePlace(city);
    const matchedHotel = hotelId
      ? hotelDirectory.find((hotel) => String(hotel.id) === String(hotelId))
      : null;
    const destinationCity = matchedHotel?.city || city;
    const matchedCity = destinationGroups.find((item) => String(item.id) === String(matchedHotel?.city_id)
      || normalizePlace(item.name) === normalizePlace(destinationCity));
    const matchedBranch = branches.find((branch) => matchedHotel
      ? String(branch.hotel_id) === String(matchedHotel.id)
      : normalizePlace(branch.city) === normalizedCity);

    setHotelDestination(label);
    setSelectedDestinationCity(matchedHotel?.city || matchedBranch?.city || city);
    setSelectedDestinationCitySlug(matchedCity?.slug || citySlug || '');
    setSelectedDestinationLocationSlug(matchedHotel ? '' : (locationSlug || ''));
    setSelectedHotelId(matchedHotel ? String(matchedHotel.id) : '');
    setSelectedBranchId(matchedBranch ? String(matchedBranch.id) : '');
    setDestinationSearch('');
    setDestinationPickerOpen(false);
  };

  const handleDestinationPick = (destination) => {
    selectDestination(destination);
    if (isDesktop) {
      window.setTimeout(() => {
        const checkInId = activeTab === 'explore' ? 'home-checkin-date' : 'booking-checkin-date';
        document.getElementById(checkInId)?.focus();
      }, 0);
    }
  };

  const handleDestinationKeyDown = (event) => {
    if (event.key === 'Enter' && event.target.classList.contains('desktop-destination-input') && destinationPickerOpen) {
      const firstOption = destinationPickerRef.current?.querySelector('[data-destination-option]');
      if (firstOption) {
        event.preventDefault();
        firstOption.click();
      }
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const options = Array.from(destinationPickerRef.current?.querySelectorAll('[data-destination-option]') || []);
    if (!options.length) return;
    event.preventDefault();
    const currentIndex = options.indexOf(document.activeElement);
    const nextIndex = currentIndex < 0
      ? (event.key === 'ArrowDown' ? 0 : options.length - 1)
      : (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    options[nextIndex].focus();
  };

  const normalizedDestinationSearch = normalizePlace(destinationSearch);
  const filteredDestinationGroups = destinationGroups.map((destination) => ({
    ...destination,
    locations: (destination.locations || []).filter((area) => !normalizedDestinationSearch
      || normalizePlace(area.name).includes(normalizedDestinationSearch)
      || normalizePlace(destination.name).includes(normalizedDestinationSearch)),
  })).filter((destination) => !normalizedDestinationSearch
    || normalizePlace(destination.name).includes(normalizedDestinationSearch)
    || destination.locations.length > 0);

  const matchingHotels = normalizedDestinationSearch
    ? hotelDirectory.filter((hotel) => [hotel.name, hotel.city, hotel.address]
      .some((value) => normalizePlace(value).includes(normalizedDestinationSearch)))
    : [];

  const updateGuestCount = (key, delta) => {
    const next = {
      ...hotelGuestCounts,
      [key]: Math.max(key === 'rooms' ? 1 : 0, Math.min(10, hotelGuestCounts[key] + delta)),
    };
    setHotelGuestCounts(next);
    setBookingForm((form) => ({ ...form, guests: Math.max(1, next.adults + next.children) }));
  };

  const handleHotelSearch = (event) => {
    event.preventDefault();
    if (!selectedDestinationCity) {
      setHotelSearchError('Hãy chọn một điểm đến trước khi tìm khách sạn.');
      setDestinationPickerOpen(true);
      return;
    }
    if (bookingForm.checkOut <= bookingForm.checkIn) {
      setRoomsError('Ngày trả phòng phải sau ngày nhận phòng.');
      return;
    }
    setRoomsError('');
    setHotelSearchError('');
    setAvailableRooms([]);
    setSelectedHotel(null);
    setActiveTab('hotel-results');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openFeaturedHotel = (hotel) => {
    const city = hotel.city || hotel.branches?.[0]?.city || '';
    const matchingCity = destinationGroups.find((destination) => normalizePlace(destination.name) === normalizePlace(city));
    setHotelDestination(city);
    setSelectedDestinationCity(city);
    setSelectedDestinationCitySlug(matchingCity?.slug || normalizePlace(city).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
    setSelectedDestinationLocationSlug('');
    setSelectedHotelId(String(hotel.id));
    openHotelDetail(hotel);
  };

  const filteredHotelResults = hotelResults.filter((hotel) => {
    const matchesStars = !minimumStars || Number(hotel.star_rating || 0) >= minimumStars;
    const matchesPrice = !hotel.startingPrice || hotel.startingPrice <= maximumPrice;
    return matchesStars && matchesPrice;
  });

  const openHotelDetail = (hotel) => {
    setSelectedHotel(hotel);
    setAvailableRooms(hotel.rooms || []);
    setSelectedBranchId(String(hotel.branches?.[0]?.id || ''));
    setActiveTab('hotel-detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const formatStayDate = (value) => {
    const date = new Date(`${value}T00:00:00`);
    return {
      day: date.toLocaleDateString('vi-VN', { day: '2-digit' }),
      month: date.toLocaleDateString('vi-VN', { month: 'long' }),
      monthYear: date.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' }),
    };
  };

  const conciergeBookingContext = useMemo(() => {
    const active =
      myBookings.find((b) => /active|đã nhận/i.test(b.status)) || myBookings[0];
    const guestName = bookingForm.fullName?.trim();
    if (!active && !guestName) return null;
    const roomLabel = active?.roomName || '';
    return {
      ...(guestName ? { guestName } : {}),
      ...(active
        ? {
            roomNumber: String(active.roomNumber).replace(/[^\dA-Za-z]/g, '') || active.roomNumber,
            roomType: active.roomName,
            checkinDate: active.checkIn,
            checkoutDate: active.checkOut,
            includesBreakfast: /deluxe|executive|presidential|suite|family/i.test(roomLabel),
          }
        : {}),
    };
  }, [myBookings, bookingForm.fullName]);

  const handleConciergeAction = (action) => {
    switch (action.action) {
      case 'VIEW_RESTAURANT_MENU':
      case 'ORDER_ROOM_SERVICE':
      case 'BOOK_SPA':
        alert('Quý khách vui lòng liên hệ trực tiếp quầy lễ tân để được phục vụ tốt nhất.');
        break;
      case 'VIEW_INVOICE':
        setActiveTab('orders');
        break;
      case 'BOOK_TRANSPORT':
        alert('Quý khách vui lòng liên hệ quầy lễ tân (1800-588-879) để đặt xe đón/tiễn sân bay.');
        break;
      default:
        break;
    }
  };

  const activeNavTab = ['explore', 'hotel', 'hotel-results', 'hotel-detail', 'tour', 'car'].includes(activeTab) ? 'home'
    : activeTab === 'orders' ? 'orders'
    : activeTab === 'account' ? 'account'
    : 'home';
  const isHotelFlow = ['hotel', 'hotel-results', 'hotel-detail'].includes(activeTab);

  const selectNavTab = (tab) => {
    const destinations = { home: 'explore', orders: 'orders', account: 'account' };
    setActiveTab(destinations[tab] || 'explore');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const requestLogin = () => {
    setAuthMode('login');
    setOtpSent(false);
    setOtpNotice('');
    setAuthModalOpen(true);
    setAuthError('');
  };

  const requestOtpLogin = (prefillEmail = '') => {
    setAuthMode('otp');
    setOtpSent(false);
    setOtpNotice('');
    setAuthError('');
    setAuthForm((prev) => ({
      ...prev,
      email: prefillEmail || prev.email,
      otp: '',
    }));
    setAuthModalOpen(true);
  };

  const appHeader = !isHotelFlow ? (
    <header className={`pwa-header ${activeTab === 'explore' ? 'pwa-header-home' : ''}`}>
      <div className="brand-logo">
        <img className="brand-logo-image" src="/icons/icon-192.png" alt="" />
        <div className="brand-copy">
          <span className="brand-name">LuxHome</span>
          <h1>{activeTab === 'explore' ? `Xin chào, ${user?.full_name?.split(' ')[0] || 'bạn'}` : 'Kỳ nghỉ của bạn'}</h1>
        </div>
      </div>

      {user ? (
        <div className="header-user-wrap">
          <span className="header-user-name">{user.full_name || 'Khách hàng'}</span>
          {tripItems.length > 0 && (
            <button
              type="button"
              className="header-logout-btn"
              aria-label={`Mở chuyến đi, ${tripItems.length} dịch vụ`}
              onClick={() => setTripCartOpen(true)}
            >
              <ShoppingBag size={15} aria-hidden="true" /> {tripItems.length}
            </button>
          )}
        </div>
      ) : (
        <div className="header-user-wrap">
          {tripItems.length > 0 && (
            <button
              type="button"
              className="header-logout-btn"
              aria-label={`Mở chuyến đi, ${tripItems.length} dịch vụ`}
              onClick={() => setTripCartOpen(true)}
            >
              <ShoppingBag size={15} aria-hidden="true" /> {tripItems.length}
            </button>
          )}
          <button type="button" className="header-guest-login-btn" onClick={requestLogin}>
            Đăng nhập
          </button>
        </div>
      )}
    </header>
  ) : null;

  return (
    <div className={`pwa-container ${isHotelFlow ? 'hotel-flow-active' : ''}`}>
      <header className="desktop-header">
        <div className="desktop-header-inner">
          <button type="button" className="desktop-brand" onClick={() => selectNavTab('home')} aria-label="Về trang chủ LuxHome">
            <img src="/icons/icon-192.png" alt="" />
            <strong>LuxHome</strong>
          </button>
          <nav className="desktop-nav" aria-label="Điều hướng desktop">
            <button type="button" className={activeNavTab === 'home' ? 'active' : ''} onClick={() => selectNavTab('home')}>Trang chủ</button>
            <button type="button" onClick={() => setActiveTab('tour')}>Tour</button>
            <button type="button" onClick={() => setActiveTab('car')}>Thuê xe</button>
            <button type="button" className={activeNavTab === 'orders' ? 'active' : ''} onClick={() => selectNavTab('orders')}>Đơn hàng</button>
          </nav>
          <div className="desktop-header-actions">
            {tripItems.length > 0 && (
              <button type="button" className="desktop-cart-button" onClick={() => setTripCartOpen(true)} aria-label={`Mở chuyến đi, ${tripItems.length} dịch vụ`}>
                <ShoppingBag size={18} /> <span>{tripItems.length}</span>
              </button>
            )}
            {user ? (
              <>
                <button type="button" className="desktop-user-button" onClick={() => selectNavTab('account')}>
                  <UserRound size={18} />
                  <span>{user.full_name || 'Tài khoản'}</span>
                </button>
                <button type="button" className="desktop-logout-button" onClick={handleLogout} aria-label="Đăng xuất">
                  <LogOut size={16} aria-hidden="true" />
                  <span>Đăng xuất</span>
                </button>
              </>
            ) : (
              <button type="button" className="desktop-login-button" onClick={requestLogin}>Đăng nhập</button>
            )}
          </div>
        </div>
      </header>

      {isOffline && (
        <div className="pwa-network-notice" role="status" aria-live="polite">
          Bạn đang ngoại tuyến. Các thao tác cần máy chủ sẽ không hoạt động cho đến khi có mạng.
        </div>
      )}
      {waitingServiceWorker && (
        <div className="pwa-update-notice" role="status" aria-live="polite">
          <span>{applyingServiceWorkerUpdate ? 'Đang cập nhật ứng dụng...' : 'Có phiên bản LuxHome mới.'}</span>
          {!applyingServiceWorkerUpdate && (
            <button type="button" onClick={() => window.dispatchEvent(new Event('pwa-apply-update'))}>
              Tải lại để cập nhật
            </button>
          )}
        </div>
      )}
      {/* Với tab tour/car, appHeader được đặt bên trong .pwa-top-area của từng section */}
      {activeTab !== 'tour' && activeTab !== 'car' && appHeader}

      {/* PAYMENT RESULT ROUTE (/payment/result?ref=...) */}
      {activeTab === 'payment-result' && (
        <PaymentResultView
          txnRef={paymentResultRef}
          onBackHome={() => {
            window.history.replaceState({}, '', '/');
            setActiveTab('explore');
          }}
          onViewOrders={() => {
            window.history.replaceState({}, '', '/');
            setActiveTab('orders');
          }}
        />
      )}

      {/* TAB 1: EXPLORE / SEARCH ROOMS */}
      {activeTab === 'explore' && (
        <main className="explore-main">
          <section className="desktop-home-hero" aria-label="Chào mừng đến LuxHome">
            <img
              className="desktop-home-hero-image"
              src={`${import.meta.env.BASE_URL}images/hero-travel.jpg`}
              alt=""
              aria-hidden="true"
            />
            <div className="desktop-home-hero-content">
              <span>Trải nghiệm lưu trú trọn vẹn</span>
              <h1>Tìm nơi lưu trú hoàn hảo cho kỳ nghỉ của bạn</h1>
              <p>Khách sạn, tour và dịch vụ thuận tiện trong một hành trình.</p>
            </div>
          </section>

          {homeNotice && <div className="home-notice" role="status">{homeNotice}</div>}

          {upcomingHotelBooking && (
            <button
              type="button"
              className="upcoming-stay-card"
              onClick={() => {
                setUpcomingHotelBookingId(upcomingHotelBooking.id);
                setActiveTab('orders');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <span className="upcoming-stay-icon"><CalendarDays size={20} aria-hidden="true" /></span>
              <span className="upcoming-stay-copy">
                <small>KỲ NGHỈ SẮP TỚI</small>
                <strong>{upcomingHotelBooking.room?.roomType?.name || 'Khách sạn'} · Nhận phòng {formatDateInput(upcomingHotelBooking.checkin_date)}</strong>
                <span>Xem thông tin nhận phòng</span>
              </span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          )}

          <section className="home-search-section" aria-labelledby="home-search-title">
            <div className="home-search-heading">
              <span className="home-search-mark"><Search size={18} aria-hidden="true" /></span>
              <div>
                <h2 id="home-search-title">Tìm chỗ nghỉ tiếp theo</h2>
                <p>Chọn điểm đến và ngày lưu trú của bạn</p>
              </div>
            </div>
            <form className="hotel-search-panel home-search-panel" onSubmit={handleHotelSearch}>
              <div
                className="destination-field-anchor"
                ref={destinationPickerRef}
                onKeyDown={handleDestinationKeyDown}
              >
                {isDesktop ? (
                  <label className="home-destination-field home-destination-input-field">
                    <MapPin size={17} aria-hidden="true" />
                    <span>
                      <small>Điểm đến</small>
                      <input
                        className="desktop-destination-input"
                        type="text"
                        value={destinationPickerOpen ? destinationSearch : hotelDestination}
                        placeholder="Bạn muốn đi đâu?"
                        autoComplete="off"
                        aria-label="Điểm đến"
                        aria-expanded={destinationPickerOpen}
                        aria-controls="desktop-destination-popover"
                        onFocus={() => setDestinationPickerOpen(true)}
                        onChange={(event) => {
                          setDestinationSearch(event.target.value);
                          setDestinationPickerOpen(true);
                        }}
                      />
                    </span>
                  </label>
                ) : (
                  <button type="button" className="home-destination-field" onClick={openDestinationPicker}>
                    <MapPin size={17} aria-hidden="true" />
                    <span>
                      <small>Điểm đến</small>
                      <strong>{hotelDestination || 'Bạn muốn đi đâu?'}</strong>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                )}
                {isDesktop && destinationPickerOpen && (
                  <div className="desktop-destination-popover" id="desktop-destination-popover">
                    <DestinationOptions
                      filteredDestinationGroups={filteredDestinationGroups}
                      matchingHotels={matchingHotels}
                      normalizedDestinationSearch={normalizedDestinationSearch}
                      onSelectDestination={handleDestinationPick}
                      desktop
                    />
                  </div>
                )}
              </div>
              <div className="home-search-date-row">
                <label className="search-control">
                  <span><CalendarDays size={14} aria-hidden="true" /> Nhận phòng</span>
                  <input
                    id="home-checkin-date"
                    type="date"
                    value={bookingForm.checkIn}
                    min={getDateInputValue()}
                    aria-label="Ngày nhận phòng"
                    onChange={(event) => {
                      const checkIn = event.target.value;
                      setBookingForm((previous) => ({
                        ...previous,
                        checkIn,
                        checkOut: previous.checkOut <= checkIn
                          ? getDateInputValue(1, new Date(`${checkIn}T00:00:00`))
                          : previous.checkOut,
                      }));
                    }}
                  />
                </label>
                <label className="search-control">
                  <span><CalendarDays size={14} aria-hidden="true" /> Trả phòng</span>
                  <input
                    type="date"
                    value={bookingForm.checkOut}
                    min={bookingForm.checkIn || getDateInputValue(1)}
                    aria-label="Ngày trả phòng"
                    onChange={(event) => setBookingForm((previous) => ({ ...previous, checkOut: event.target.value }))}
                  />
                </label>
              </div>
              <label className="search-control home-guest-select">
                <span><Users size={14} aria-hidden="true" /> Số khách</span>
                <select
                  value={hotelGuestCounts.adults + hotelGuestCounts.children}
                  aria-label="Số khách"
                  onChange={(event) => {
                    const adults = Number(event.target.value);
                    setHotelGuestCounts((previous) => ({ ...previous, adults, children: 0 }));
                    setBookingForm((previous) => ({ ...previous, guests: adults }));
                  }}
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((count) => (
                    <option key={count} value={count}>{count} khách</option>
                  ))}
                </select>
              </label>
              <button type="submit" className="home-search-submit"><Search size={17} aria-hidden="true" /> Tìm phòng</button>
            </form>
          </section>

          <div className="quick-category-wrap">
            <div className="quick-categories quick-services">
              {visibleCategoryGridItems.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  className="quick-category item"
                  onClick={() => handleCategoryClick(id)}
                >
                  <span className="quick-category-icon" aria-hidden="true">
                    <Icon size={23} strokeWidth={1.75} />
                  </span>
                  <span className="quick-category-label">{label}</span>
                </button>
              ))}
            </div>
          </div>

          <section className="explore-section destination-section" aria-labelledby="popular-destinations-title">
            <div className="explore-section-heading">
              <div>
                <h2 id="popular-destinations-title">Điểm đến phổ biến</h2>
                <p className="home-section-caption">Khám phá những nơi được yêu thích</p>
              </div>
            </div>
            <div className="popular-destination-list">
              {POPULAR_DESTINATIONS.map((destination) => (
                <button
                  key={destination.slug}
                  type="button"
                  className="popular-destination-card"
                  onClick={() => handlePopularDestination(destination)}
                  aria-label={`Tìm khách sạn tại ${destination.name}`}
                >
                  <img src={destination.image} alt="" loading="lazy" />
                  <span>{destination.name}</span>
                </button>
              ))}
            </div>
          </section>

          {(featuredHotelsLoading || featuredHotels.length > 0 || featuredHotelsError) && (
            <section className="explore-section featured-hotels-section" aria-labelledby="featured-hotels-title">
              <div className="explore-section-heading">
                <div>
                  <h2 id="featured-hotels-title">Khách sạn nổi bật</h2>
                  <p className="home-section-caption">Gợi ý còn phòng cho ngày bạn chọn</p>
                </div>
                <button type="button" className="text-link" onClick={scrollToRooms}>Xem tất cả</button>
              </div>
              {featuredHotelsLoading ? (
                <div className="suggest-list" aria-label="Đang tải khách sạn nổi bật" aria-busy="true">
                  {[1, 2, 3].map((item) => <div key={item} className="hotel-skeleton-card"><span /><i /><i /></div>)}
                </div>
              ) : featuredHotelsError ? (
                <div className="home-featured-error" role="alert">
                  <span>{featuredHotelsError}</span>
                  <button type="button" onClick={() => setFeaturedHotelsAttempt((attempt) => attempt + 1)}>
                    <RefreshCw size={14} aria-hidden="true" /> Thử lại
                  </button>
                </div>
              ) : (
                <div className="suggest-list">
                  {featuredHotels.map((hotel) => (
                    <button key={hotel.id} type="button" className="suggest-card" onClick={() => openFeaturedHotel(hotel)}>
                      <img className="suggest-image" src={hotel.heroImage} alt={hotel.name} loading="lazy" />
                      <span className="suggest-info">
                        <strong className="suggest-name">{hotel.name}</strong>
                        <span className="suggest-rating">★ {Number(hotel.average_rating || hotel.star_rating || 0).toFixed(1)} · {hotel.city || 'Việt Nam'}</span>
                        <span className="suggest-price">{hotel.startingPrice ? <>{formatCurrency(hotel.startingPrice)} <small>/ đêm</small></> : 'Xem giá phòng'}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="explore-section">
            <div className="explore-section-heading">
              <h2>Ưu đãi &amp; khuyến mãi</h2>
              <span className="section-sparkle" aria-hidden="true">✦</span>
            </div>
            <div className="promo-list">
              <article className="promo-card promo-card-primary">
                <span className="promo-tag">LUXHOME EXCLUSIVE</span>
                <h3>Giảm đến 20%</h3>
                <p>Ưu đãi đặc biệt khi đặt phòng trực tiếp trên LuxHome.</p>
                <button type="button" onClick={scrollToRooms}>Khám phá ngay <ArrowRight size={14} /></button>
              </article>
              <article className="promo-card promo-card-weekend">
                <span className="promo-tag">KỲ NGHỈ CUỐI TUẦN</span>
                <h3>Đổi gió cuối tuần</h3>
                <p>Chọn nơi nghỉ phù hợp cho chuyến đi sắp tới.</p>
                <button type="button" onClick={scrollToRooms}>Tìm phòng <ArrowRight size={14} /></button>
              </article>
            </div>
          </section>

          <section className="explore-section home-service-section" aria-labelledby="home-services-title">
            <div className="explore-section-heading">
              <div>
                <h2 id="home-services-title">Tour &amp; thuê xe hot</h2>
                <p className="home-section-caption">Thêm trải nghiệm cho chuyến đi của bạn</p>
              </div>
            </div>
            <div className="home-service-cards">
              <button type="button" className="home-service-card home-tour-card" onClick={() => handleCategoryClick('tour')}>
                <span className="home-service-icon"><Map size={19} aria-hidden="true" /></span>
                <span><strong>Tour du lịch</strong><small>Khám phá điểm đến theo cách riêng</small></span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>
              <button type="button" className="home-service-card home-car-card" onClick={() => handleCategoryClick('car')}>
                <span className="home-service-icon"><CarFront size={19} aria-hidden="true" /></span>
                <span><strong>Thuê xe</strong><small>Chủ động lịch trình, thoải mái di chuyển</small></span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            </div>
          </section>

          <section className="explore-section home-benefits-section" aria-labelledby="home-benefits-title">
            <div className="explore-section-heading">
              <h2 id="home-benefits-title">Vì sao chọn LuxHome?</h2>
            </div>
            <div className="home-benefit-list">
              <div><BadgePercent size={21} aria-hidden="true" /><strong>Giá tốt</strong><span>Ưu đãi trực tiếp</span></div>
              <div><ShieldCheck size={21} aria-hidden="true" /><strong>Đặt an tâm</strong><span>Thông tin rõ ràng</span></div>
              <div><Headphones size={21} aria-hidden="true" /><strong>Hỗ trợ</strong><span>Đồng hành 24/7</span></div>
            </div>
          </section>

        </main>
      )}

      {activeTab === 'tour' && (
        <main className="travel-page-shell">
          <TourSection
            user={user}
            topHeader={appHeader}
            onRequestOtpLogin={(email) => requestOtpLogin(email)}
            onViewOrders={() => setActiveTab('orders')}
          />
        </main>
      )}

      {activeTab === 'car' && (
        <main className="travel-page-shell">
          <CarSection
            user={user}
            topHeader={appHeader}
            onRequestOtpLogin={(email) => requestOtpLogin(email)}
            onViewOrders={() => setActiveTab('orders')}
          />
        </main>
      )}

      {!isDesktop && activeTab === 'hotel' && (
        <main className="hotel-search-screen">
          <form className="hotel-search-form" onSubmit={handleHotelSearch}>
            <header className="hotel-search-header">
              <button type="button" className="hotel-search-back" onClick={() => setActiveTab('explore')} aria-label="Quay lại trang chủ">
                <ArrowLeft size={21} />
              </button>
              <h1>Tìm khách sạn</h1>
              <span className="hotel-search-header-spacer" aria-hidden="true" />
            </header>

            <div
              className="destination-field-anchor hotel-destination-anchor"
              ref={destinationPickerRef}
              onKeyDown={handleDestinationKeyDown}
            >
              {isDesktop ? (
                <label className="hotel-location-field hotel-location-input-field">
                  <MapPin size={20} aria-hidden="true" />
                  <input
                    className="desktop-destination-input"
                    type="text"
                    value={destinationPickerOpen ? destinationSearch : hotelDestination}
                    placeholder="Tìm địa điểm hoặc khách sạn"
                    autoComplete="off"
                    aria-label="Chọn địa điểm"
                    aria-expanded={destinationPickerOpen}
                    aria-controls="desktop-destination-popover"
                    onFocus={() => setDestinationPickerOpen(true)}
                    onChange={(event) => {
                      setDestinationSearch(event.target.value);
                      setDestinationPickerOpen(true);
                    }}
                  />
                </label>
              ) : (
                <button type="button" className="hotel-location-field" onClick={openDestinationPicker} aria-label="Chọn địa điểm">
                  <span className={hotelDestination ? 'has-destination' : ''}>
                    {hotelDestination || 'Tìm địa điểm hoặc khách sạn'}
                  </span>
                  <Search size={20} aria-hidden="true" />
                </button>
              )}
              {isDesktop && destinationPickerOpen && (
                <div className="desktop-destination-popover" id="desktop-destination-popover">
                  <DestinationOptions
                    filteredDestinationGroups={filteredDestinationGroups}
                    matchingHotels={matchingHotels}
                    normalizedDestinationSearch={normalizedDestinationSearch}
                    onSelectDestination={handleDestinationPick}
                    desktop
                  />
                </div>
              )}
            </div>

            <section className="hotel-detail-card hotel-date-card" aria-label="Ngày lưu trú">
              <CalendarDays className="hotel-detail-icon" size={21} aria-hidden="true" />
              <div className="hotel-date-item">
                <span className="hotel-detail-label">Nhận phòng</span>
                <strong>{formatStayDate(bookingForm.checkIn).day}</strong>
                <span className="hotel-date-month">{formatStayDate(bookingForm.checkIn).monthYear}</span>
                <div className="hotel-date-edit">
                  <span><CalendarDays size={12} aria-hidden="true" /> Chỉnh ngày</span>
                  <input
                    id="booking-checkin-date"
                    type="date"
                    className="hotel-date-native-input"
                    value={bookingForm.checkIn}
                    min={getDateInputValue()}
                    aria-label="Chỉnh ngày nhận phòng"
                    onChange={(event) => {
                      const checkIn = event.target.value;
                      setBookingForm((previous) => ({
                        ...previous,
                        checkIn,
                        checkOut: previous.checkOut <= checkIn
                          ? getDateInputValue(1, new Date(`${checkIn}T00:00:00`))
                          : previous.checkOut,
                      }));
                    }}
                  />
                </div>
              </div>
              <ArrowRight className="hotel-date-arrow" size={19} aria-hidden="true" />
              <div className="hotel-date-item">
                <span className="hotel-detail-label">Trả phòng</span>
                <strong>{formatStayDate(bookingForm.checkOut).day}</strong>
                <span className="hotel-date-month">{formatStayDate(bookingForm.checkOut).monthYear}</span>
                <div className="hotel-date-edit">
                  <span><CalendarDays size={12} aria-hidden="true" /> Chỉnh ngày</span>
                  <input
                    id="booking-checkout-date"
                    type="date"
                    className="hotel-date-native-input"
                    value={bookingForm.checkOut}
                    min={bookingForm.checkIn || getDateInputValue(1)}
                    aria-label="Chỉnh ngày trả phòng"
                    onChange={(event) => setBookingForm((previous) => ({ ...previous, checkOut: event.target.value }))}
                  />
                </div>
              </div>
            </section>

            <section className={`hotel-detail-card hotel-guests-card ${guestExpanded ? 'is-expanded' : ''}`}>
              <Users className="hotel-detail-icon" size={21} aria-hidden="true" />
              <button type="button" className="hotel-guest-summary" onClick={() => setGuestExpanded((expanded) => !expanded)} aria-expanded={guestExpanded}>
                <span className="hotel-detail-label">Khách và phòng</span>
                <span>{hotelGuestCounts.rooms} Phòng · {hotelGuestCounts.adults} Người lớn · {hotelGuestCounts.children} Trẻ em · {hotelGuestCounts.infants} Em bé</span>
              </button>
              {guestExpanded && (
                <div className="hotel-guest-options">
                  {[
                    ['rooms', 'Phòng'],
                    ['adults', 'Người lớn'],
                    ['children', 'Trẻ em'],
                    ['infants', 'Em bé'],
                  ].map(([key, label]) => (
                    <div className="hotel-guest-row" key={key}>
                      <span>{label}</span>
                      <div className="hotel-stepper">
                        <button type="button" onClick={() => updateGuestCount(key, -1)} aria-label={`Giảm ${label}`}><Minus size={15} /></button>
                        <strong>{hotelGuestCounts[key]}</strong>
                        <button type="button" onClick={() => updateGuestCount(key, 1)} aria-label={`Tăng ${label}`}><Plus size={15} /></button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {user && (
              <section className={`hotel-detail-card hotel-promo-card ${promoExpanded ? 'is-expanded' : ''}`}>
                <Tag className="hotel-detail-icon" size={20} aria-hidden="true" />
                <button type="button" className="hotel-promo-trigger" onClick={() => setPromoExpanded((expanded) => !expanded)} aria-expanded={promoExpanded}>
                  <span><strong>Mã ưu đãi</strong><small>{promoCode || 'Chọn hoặc nhập mã'}</small></span>
                  <ArrowRight size={18} aria-hidden="true" />
                </button>
                {promoExpanded && (
                  <input
                    className="hotel-promo-input"
                    type="text"
                    placeholder="Nhập mã ưu đãi"
                    value={promoCode}
                    onChange={(event) => setPromoCode(event.target.value.toUpperCase())}
                    aria-label="Mã ưu đãi"
                  />
                )}
              </section>
            )}

            {(hotelSearchError || roomsError) && <p className="hotel-form-error" role="alert">{hotelSearchError || roomsError}</p>}
            <button type="submit" className="hotel-search-button">Tìm kiếm</button>
          </form>
        </main>
      )}

      {destinationPickerOpen && !isDesktop && ['hotel', 'explore'].includes(activeTab) && (
        <AccessibleDialog
          as="section"
          className="destination-picker-overlay"
          ariaLabelledBy="destination-picker-title"
          onClose={() => setDestinationPickerOpen(false)}
        >
          <header className="hotel-search-header">
            <button type="button" className="hotel-search-back" onClick={() => setDestinationPickerOpen(false)} aria-label="Quay lại tìm kiếm">
              <ArrowLeft size={21} />
            </button>
            <h1 id="destination-picker-title">Chọn điểm đến</h1>
            <span className="hotel-search-header-spacer" aria-hidden="true" />
          </header>
          <label className="destination-picker-search">
            <Search size={18} aria-hidden="true" />
            <input
              data-dialog-autofocus
              type="search"
              placeholder="Tìm địa điểm, khu vực hoặc khách sạn"
              value={destinationSearch}
              onChange={(event) => setDestinationSearch(event.target.value)}
              aria-label="Tìm địa điểm, khu vực hoặc khách sạn"
            />
          </label>
          <DestinationOptions
            filteredDestinationGroups={filteredDestinationGroups}
            matchingHotels={matchingHotels}
            normalizedDestinationSearch={normalizedDestinationSearch}
            onSelectDestination={selectDestination}
          />
        </AccessibleDialog>
      )}

      {activeTab === 'hotel-results' && (
        <main className="hotel-results-screen">
          <header className="hotel-search-header hotel-results-header">
            <button
              type="button"
              className="hotel-search-back"
              onClick={() => setActiveTab(isDesktop ? 'explore' : 'hotel')}
              aria-label={isDesktop ? 'Quay lại trang chủ' : 'Sửa tìm kiếm'}
            >
              <ArrowLeft size={21} />
            </button>
            <h1>Kết quả khách sạn</h1>
            <button
              type="button"
              className="hotel-results-edit"
              onClick={() => setActiveTab(isDesktop ? 'explore' : 'hotel')}
            >
              Sửa
            </button>
          </header>
          <div className="hotel-search-summary-grid">
            <div><span>Điểm đến</span><strong>{hotelDestination || selectedDestinationCity}</strong></div>
            <div><span>Ngày</span><strong>{formatStayDate(bookingForm.checkIn).day}/{new Date(`${bookingForm.checkIn}T00:00:00`).getMonth() + 1}–{formatStayDate(bookingForm.checkOut).day}/{new Date(`${bookingForm.checkOut}T00:00:00`).getMonth() + 1}</strong></div>
            <div><span>Phòng</span><strong>{hotelGuestCounts.rooms}</strong></div>
            <div><span>Khách</span><strong>{hotelGuestCounts.adults + hotelGuestCounts.children}</strong></div>
          </div>

          <div className="hotel-result-tools">
            <button type="button" onClick={() => setMapOpen(true)}><MapPin size={16} /> Bản đồ</button>
            <button type="button" onClick={() => setHotelFilterOpen(true)}><span aria-hidden="true">⚙</span> Bộ lọc</button>
            <span>{filteredHotelResults.length} khách sạn</span>
          </div>

          {hotelRoomAvailabilityError && !hotelsLoading && !hotelSearchError && (
            <div className="data-load-error" role="alert">
              <AlertCircle size={20} aria-hidden="true" />
              <p>{hotelRoomAvailabilityError}</p>
              <button type="button" onClick={() => setHotelSearchAttempt((attempt) => attempt + 1)}>
                <RefreshCw size={15} aria-hidden="true" /> Thử tải lại
              </button>
            </div>
          )}

          {hotelsLoading ? (
            <div className="rooms-empty">Đang tìm khách sạn phù hợp...</div>
          ) : hotelSearchError ? (
            <div className="rooms-error" role="alert">
              <p>{hotelSearchError}</p>
              <button type="button" onClick={() => setHotelSearchAttempt((attempt) => attempt + 1)}>
                <RefreshCw size={15} aria-hidden="true" /> Thử lại
              </button>
            </div>
          ) : filteredHotelResults.length === 0 ? (
            <div className="rooms-empty">Không tìm thấy khách sạn phù hợp với lựa chọn này.</div>
          ) : (
            <div className="hotel-results-list">
              {filteredHotelResults.map((hotel) => (
                <article className="hotel-result-card" key={hotel.id}>
                  <button type="button" className="hotel-result-main" onClick={() => openHotelDetail(hotel)}>
                    <img className="hotel-result-image" src={hotel.heroImage} alt={hotel.name} />
                    <span className="hotel-result-content">
                      <strong className="hotel-result-name">{hotel.name}</strong>
                      <span className="hotel-result-address"><MapPin size={13} /> {hotel.displayAddress}</span>
                      <span className="hotel-result-rating">
                        <span>{'★'.repeat(Math.max(0, Math.min(5, Number(hotel.star_rating || 0))))}</span>
                        {hotel.average_rating ? `${Number(hotel.average_rating).toFixed(1)} / 5` : `${hotel.star_rating || 0} sao`}
                        <small>{hotel.reviewCount ? `${hotel.reviewCount} đánh giá` : 'Chưa có đánh giá'}</small>
                      </span>
                      <span className="hotel-result-price">
                        {hotel.startingPrice ? <>{formatCurrency(hotel.startingPrice)} <small>/ đêm</small></> : 'Chưa có giá phòng'}
                      </span>
                    </span>
                    <ArrowRight className="hotel-result-arrow" size={18} />
                  </button>
                  <button type="button" className="hotel-result-detail-link" onClick={() => openHotelDetail(hotel)}>Xem chi tiết</button>
                </article>
              ))}
            </div>
          )}

          {hotelFilterOpen && (
            <div className="hotel-overlay" role="presentation" onClick={(event) => event.target === event.currentTarget && setHotelFilterOpen(false)}>
              <AccessibleDialog
                as="section"
                className="hotel-filter-sheet"
                ariaLabelledBy="hotel-filter-title"
                onClose={() => setHotelFilterOpen(false)}
              >
                <header><h2 id="hotel-filter-title">Bộ lọc khách sạn</h2><button type="button" onClick={() => setHotelFilterOpen(false)} aria-label="Đóng bộ lọc">×</button></header>
                <label className="hotel-filter-price">
                  <span>Giá tối đa mỗi đêm</span>
                  <strong>{formatCurrency(maximumPrice)}</strong>
                  <input type="range" min="500000" max="10000000" step="250000" value={maximumPrice} onChange={(event) => setMaximumPrice(Number(event.target.value))} />
                </label>
                <div className="hotel-filter-stars">
                  <span>Hạng sao tối thiểu</span>
                  <div>{[0, 3, 4, 5].map((stars) => (
                    <button type="button" className={minimumStars === stars ? 'active' : ''} key={stars} onClick={() => setMinimumStars(stars)}>
                      {stars ? `${stars}+ sao` : 'Tất cả'}
                    </button>
                  ))}</div>
                </div>
                <button type="button" className="hotel-filter-apply" onClick={() => setHotelFilterOpen(false)}>Xem {filteredHotelResults.length} khách sạn</button>
              </AccessibleDialog>
            </div>
          )}

          {mapOpen && (
            <div className="hotel-overlay" role="presentation" onClick={(event) => event.target === event.currentTarget && setMapOpen(false)}>
              <AccessibleDialog
                as="section"
                className="hotel-map-sheet"
                ariaLabelledBy="hotel-map-title"
                onClose={() => setMapOpen(false)}
              >
                <header><h2 id="hotel-map-title">Bản đồ · {selectedDestinationCity}</h2><button type="button" onClick={() => setMapOpen(false)} aria-label="Đóng bản đồ">×</button></header>
                <iframe title={`Bản đồ ${selectedDestinationCity}`} src={`https://maps.google.com/maps?q=${encodeURIComponent(selectedDestinationCity)}&output=embed`} loading="lazy" />
              </AccessibleDialog>
            </div>
          )}
        </main>
      )}

      {activeTab === 'hotel-detail' && selectedHotel && (() => {
        const hotelRooms = selectedHotel.rooms || [];
        const uniqueAmenities = Array.from(new Set(
          hotelRooms.flatMap((room) => (room.allAmenities?.length ? room.allAmenities : room.amenities || []))
            .map(formatAmenityLabel)
            .filter(Boolean)
        ));
        const lat = Number(selectedHotel.latitude ?? selectedHotel.branches?.[0]?.latitude);
        const lng = Number(selectedHotel.longitude ?? selectedHotel.branches?.[0]?.longitude);
        const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
        const starCount = Math.max(0, Math.min(5, Number(selectedHotel.star_rating || 0)));
        const branchPhone = selectedHotel.phone || selectedHotel.branches?.[0]?.phone;
        const branchEmail = selectedHotel.email || selectedHotel.branches?.[0]?.email;
        const mapEmbedUrl = hasCoords
          ? `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.012}%2C${lat - 0.008}%2C${lng + 0.012}%2C${lat + 0.008}&layer=mapnik&marker=${lat}%2C${lng}`
          : '';
        const googleMapsUrl = hasCoords
          ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
          : '';

        return (
          <div className="hotel-detail-screen">
            <header className="hotel-search-header hotel-results-header">
              <button type="button" className="hotel-search-back" onClick={() => setActiveTab('hotel-results')} aria-label="Quay lại kết quả">
                <ArrowLeft size={21} />
              </button>
              <h1>Chi tiết khách sạn</h1>
              <span className="hotel-search-header-spacer" />
            </header>

            <div className="detail-layout">
              <main className="detail-main">
                <img className="hotel-detail-hero" src={selectedHotel.heroImage} alt={selectedHotel.name} />

                <section className="detail-card hotel-detail-info">
                  <div className="detail-header-group">
                    <h2>{selectedHotel.name}</h2>
                    <div className="hotel-result-rating">
                      <span>{'★'.repeat(starCount)}</span>
                      <strong>{starCount} sao</strong>
                      <small>{selectedHotel.reviewCount ? `· ${selectedHotel.reviewCount} đánh giá` : '· Chưa có đánh giá'}</small>
                    </div>
                    <p className="detail-address">
                      <MapPin size={15} aria-hidden="true" />
                      <span>{selectedHotel.displayAddress}</span>
                    </p>
                  </div>

                  {selectedHotel.description && (
                    <p className="hotel-detail-description">{selectedHotel.description}</p>
                  )}

                  {(branchPhone || branchEmail) && (
                    <div className="detail-contact-row">
                      {branchPhone && <span><Phone size={14} aria-hidden="true" /> {branchPhone}</span>}
                      {branchEmail && <span><Mail size={14} aria-hidden="true" /> {branchEmail}</span>}
                    </div>
                  )}
                </section>

                {uniqueAmenities.length > 0 && (
                  <section className="detail-card detail-section">
                    <h3 className="detail-section-title">Tiện ích nổi bật</h3>
                    <div className="detail-amenities-grid">
                      {uniqueAmenities.map((amenity) => {
                        const Icon = getAmenityIcon(amenity);
                        return (
                          <div key={amenity} className="detail-amenity-item">
                            <span className="detail-amenity-icon" aria-hidden="true"><Icon size={16} /></span>
                            <span>{amenity}</span>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {hasCoords && (
                  <section className="detail-card detail-section">
                    <div className="detail-section-head">
                      <h3 className="detail-section-title">Vị trí trên bản đồ</h3>
                      <a
                        className="detail-map-link"
                        href={googleMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Mở Google Maps <ExternalLink size={13} aria-hidden="true" />
                      </a>
                    </div>
                    <div className="detail-map-frame">
                      <iframe
                        title={`Bản đồ vị trí ${selectedHotel.name}`}
                        src={mapEmbedUrl}
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                      />
                    </div>
                  </section>
                )}
              </main>

              <aside className="detail-rooms" aria-label="Phòng còn trống">
                <div className="hotel-detail-rooms-heading">
                  <h3>Phòng còn trống</h3>
                  <span className="detail-rooms-count">{hotelRooms.length} phòng</span>
                </div>

                {hotelRooms.length ? (
                  <div className="room-list hotel-detail-room-list">
                    {hotelRooms.map((room) => (
                      <article key={room.id} className="pwa-room-card detail-room-card">
                        <div className="room-img-wrapper" style={{ backgroundImage: `url(${room.image})` }}>
                          <div className="room-badge">{room.category}</div>
                        </div>
                        <div className="room-card-info">
                          <h3>{room.name}</h3>
                          <div className="detail-room-meta">
                            {room.maxGuests > 0 && (
                              <span><Users size={13} aria-hidden="true" /> Tối đa {room.maxGuests} khách</span>
                            )}
                            {room.floor ? (
                              <span><Hotel size={13} aria-hidden="true" /> Tầng {room.floor}</span>
                            ) : null}
                          </div>
                          {room.roomTypeDescription && (
                            <p className="detail-room-desc">{room.roomTypeDescription}</p>
                          )}
                          <div className="room-amenities">
                            {(room.amenities || []).map((amenity, index) => (
                              <span key={index}>✓ {formatAmenityLabel(amenity)}</span>
                            ))}
                          </div>
                          <div className="room-price-row">
                            <div className="price-text">{formatCurrency(room.price)} <span>/đêm</span></div>
                            <button
                              type="button"
                              className="btn-book"
                              onClick={() => {
                                setSelectedBranchId(String(room.hotel_branch_id));
                                setShowBookingModal(room);
                              }}
                            >
                              Đặt phòng
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="rooms-empty">Không có phòng trống phù hợp trong thời gian này.</div>
                )}
              </aside>
            </div>
          </div>
        );
      })()}

      {/* TAB 2: ĐƠN HÀNG (ORDERS) */}
      {activeTab === 'orders' && (
        <main className="page-orders">
          <div className="orders-page-container">
            {user ? (
              <OrdersTab
                user={user}
                localOrders={myBookings}
                initialHotelBookingId={upcomingHotelBookingId}
                isDesktop={isDesktop}
                onExplore={() => {
                  setActiveTab('explore');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            ) : (
              <>
                <h1 className="orders-page-title">Đơn hàng của tôi</h1>
                <AuthRequiredScreen
                  title="Đăng nhập để xem đơn hàng"
                  description="Đăng nhập để theo dõi đặt phòng, tour và các dịch vụ của bạn."
                  onLoginRequest={requestLogin}
                />
                <section className="guest-orders-help">
                  <h2>Đặt phòng với tư cách khách?</h2>
                  <p>Mở liên kết theo dõi trong email xác nhận để xem hoặc quản lý đơn hàng của bạn.</p>
                </section>
              </>
            )}
          </div>
        </main>
      )}

      {/* TAB 4: TÀI KHOẢN (ACCOUNT) */}
      {activeTab === 'account' && (
        user ? (
          <AccountTab
            user={user}
            onLogout={handleLogout}
            onLoginRequest={requestLogin}
            onGoToBooking={() => {
              setActiveTab('explore');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : (
          <AuthRequiredScreen
            title="Đăng nhập để xem tài khoản"
            description="Đăng nhập để quản lý thông tin cá nhân và các tùy chọn tài khoản."
            onLoginRequest={requestLogin}
          />
        )
      )}


      {/* MODAL: BOOKING — Multi-step BookingFlow */}
      {showBookingModal && (
        <BookingFlow
          room={showBookingModal}
          user={user}
          bookingForm={bookingForm}
          onClose={() => setShowBookingModal(null)}
          onChangeDates={() => {
            setShowBookingModal(null);
            if (isDesktop) {
              setActiveTab('explore');
              setTimeout(() => document.getElementById('home-checkin-date')?.focus(), 0);
              return;
            }
            setTimeout(() => document.getElementById('booking-checkin-date')?.focus(), 0);
          }}
          onViewSimilarRooms={() => {
            setShowBookingModal(null);
            loadAvailableRooms();
          }}
          onLoginRequest={() => { setShowBookingModal(null); setAuthMode('login'); setAuthModalOpen(true); setAuthError(''); }}
          onConfirm={async ({ contactInfo, bookingMode, totalPrice, idempotencyKey }) => {
            // Sync contactInfo back into bookingForm state
            setBookingForm((prev) => ({
              ...prev,
              fullName: contactInfo.fullName,
              phone: contactInfo.phone,
              email: contactInfo.email,
            }));

            const selectedRoom = availableRooms.find((room) => room.id === Number(showBookingModal?.id)) || showBookingModal;
            if (!selectedRoom?.id) throw new Error('Bạn chưa chọn phòng hợp lệ để đặt.');
            const hotelBranchId = Number(selectedBranchId || selectedRoom.hotel_branch_id);
            if (!Number.isInteger(hotelBranchId) || hotelBranchId <= 0) {
              throw new Error('Không xác định được chi nhánh của phòng đã chọn.');
            }

            let customerId = user?.customerId;
            if (!customerId && user) {
              customerId = await ensureCustomerProfile(user);
            }

            const payload = {
              customer_id: customerId ? Number(customerId) : undefined,
              guest_name: contactInfo.fullName,
              guest_email: contactInfo.email,
              guest_phone: contactInfo.phone,
              room_id: Number(selectedRoom.id),
              hotel_branch_id: hotelBranchId,
              checkin_date: bookingForm.checkIn,
              checkout_date: bookingForm.checkOut,
              num_guests: Number(bookingForm.guests || 1),
              special_requests: 'Booked through LuxStay PWA',
              booking_source: user ? 'Web' : 'Guest',
            };

            const response = await api.post('/bookings', payload, {
              headers: { 'Idempotency-Key': idempotencyKey },
            });
            const createdBooking = response?.data?.data;

            const newBk = {
              id: `BK${createdBooking?.id || Math.floor(1000 + Math.random() * 9000)}`,
              roomName: selectedRoom.name,
              roomNumber: selectedRoom.roomNumber || 'Dự kiến',
              checkIn: bookingForm.checkIn,
              checkOut: bookingForm.checkOut,
              totalPrice: totalPrice || (Number(selectedRoom.price || 0) * Math.max(1, Math.ceil((new Date(bookingForm.checkOut) - new Date(bookingForm.checkIn)) / (1000 * 60 * 60 * 24)))),
              status: 'Confirmed (Chờ Check-in)'
            };

            setMyBookings((prev) => [newBk, ...prev]);

            return {
              bookingId: createdBooking?.id,
              bookingCode: createdBooking?.booking_code || response?.data?.bookingCode,
              paymentAccessToken: response?.data?.paymentAccessToken,
              emailSent: response?.data?.emailSent === true,
              booking: createdBooking,
            };
          }}
        />
      )}

      <TripCartDrawer
        isOpen={tripCartOpen}
        onClose={() => setTripCartOpen(false)}
        tripItems={tripItems}
        onRemoveItem={(itemId) => setTripItems((items) => items.filter((item) => item.id !== itemId))}
        onProceedCheckout={() => setTripCheckoutOpen(true)}
      />

      {tripCheckoutOpen && (
        <UnifiedCheckoutModal
          isOpen
          onClose={() => setTripCheckoutOpen(false)}
          items={tripItems}
          user={user}
          onSuccess={() => {
            setTripItems([]);
            setActiveTab('orders');
          }}
        />
      )}

      {!isHotelFlow && (
        <ConciergeChat
          open={conciergeOpen}
          onOpenChange={setConciergeOpen}
          bookingContext={conciergeBookingContext}
          onSuggestedAction={handleConciergeAction}
          compact={activeTab === 'orders'}
        />
      )}

      <footer className="desktop-footer">
        <div className="desktop-footer-inner">
          <div className="desktop-footer-about">
            <strong className="desktop-footer-brand">LuxHome</strong>
            <p>
              Hệ thống đặt phòng khách sạn, tour tham quan và thuê xe du lịch đồng bộ,
              minh bạch chi phí cho mọi hành trình của bạn.
            </p>
            <ul className="desktop-footer-meta">
              <li>
                <MapPin size={14} aria-hidden="true" />
                <span>Tầng 12, LuxHome Tower, 128 Nguyễn Huệ, Q.1, TP.HCM</span>
              </li>
              <li>
                <Mail size={14} aria-hidden="true" />
                <a href="mailto:support@luxhome.vn">support@luxhome.vn</a>
              </li>
              <li>
                <Clock size={14} aria-hidden="true" />
                <span>Hỗ trợ trực tuyến &amp; lễ tân 24/7</span>
              </li>
            </ul>
          </div>

          <div>
            <strong>Hỗ trợ khách hàng</strong>
            <a href="tel:1800588879">
              <Phone size={13} aria-hidden="true" /> Hotline 1800-588-879 (Miễn phí)
            </a>
            <button type="button" onClick={() => setConciergeOpen(true)}>
              <Headphones size={13} aria-hidden="true" /> Trò chuyện với LuxBot AI
            </button>
            <span className="desktop-footer-text">Chính sách hoàn hủy linh hoạt</span>
            <span className="desktop-footer-text">Bảo mật thông tin khách hàng</span>
            <span className="desktop-footer-text">Hướng dẫn nhận phòng trực tuyến</span>
          </div>

          <div>
            <strong>Khám phá &amp; Liên kết</strong>
            <button type="button" onClick={() => selectNavTab('home')}>Trang chủ</button>
            <button type="button" onClick={() => { setActiveTab('tour'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Tour du lịch</button>
            <button type="button" onClick={() => { setActiveTab('car'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Thuê xe riêng</button>
            <button type="button" onClick={() => selectNavTab('orders')}>Đơn hàng của tôi</button>
            <button type="button" onClick={() => selectNavTab('account')}>Tài khoản thành viên</button>
          </div>

          <div>
            <strong>Điểm đến &amp; Thanh toán</strong>
            <span className="desktop-footer-text">Hà Nội · Đà Nẵng · Nha Trang</span>
            <span className="desktop-footer-text">Phú Quốc · Đà Lạt · TP.HCM</span>
            <strong className="desktop-footer-subheading">Thanh toán hỗ trợ</strong>
            <div className="desktop-footer-badges" aria-label="Phương thức thanh toán hỗ trợ">
              <span>VietQR</span>
              <span>MoMo</span>
              <span>ZaloPay</span>
              <span>Visa/Master</span>
            </div>
          </div>

          <div className="desktop-footer-bottom">
            <small>© {new Date().getFullYear()} LuxHome Hotel &amp; Travel System. Bảo lưu mọi quyền.</small>
            <small>ĐKKD số 0316892410 · Sở KH&amp;ĐT TP.HCM · Phiên bản khách hàng</small>
          </div>
        </div>
      </footer>

      {!user && authModalOpen && (
        <AccessibleDialog
          className="modal-pwa auth-modal"
          ariaLabelledBy="auth-dialog-title"
          onClose={() => setAuthModalOpen(false)}
        >
          <div className="modal-pwa-content auth-dialog">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h3 id="auth-dialog-title" style={{ fontSize: '18px', fontWeight: '700', color: 'var(--text-primary)' }}>Tài khoản LuxHome</h3>
              <button type="button" style={{ background: 'none', border: 'none', color: 'var(--text-primary)', fontSize: '22px', cursor: 'pointer', padding: '4px 8px' }} onClick={() => setAuthModalOpen(false)} aria-label="Đóng đăng nhập">✕</button>
            </div>

            <div className="auth-toggle">
              <button
                type="button"
                className={authMode === 'login' ? 'active' : ''}
                onClick={() => { setAuthMode('login'); setAuthError(''); setOtpNotice(''); }}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                className={authMode === 'otp' ? 'active' : ''}
                onClick={() => { setAuthMode('otp'); setAuthError(''); setOtpNotice(''); }}
              >
                OTP Email
              </button>
              <button
                type="button"
                className={authMode === 'register' ? 'active' : ''}
                onClick={() => { setAuthMode('register'); setAuthError(''); setOtpNotice(''); }}
              >
                Đăng ký
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="auth-form">
              {authMode === 'register' && (
                <label className="auth-field">
                  <span>Họ và tên</span>
                  <input
                    type="text"
                    className="auth-input"
                    placeholder="Nguyễn Văn A"
                    value={authForm.full_name}
                    onChange={(e) => setAuthForm({ ...authForm, full_name: e.target.value })}
                    required
                  />
                </label>
              )}

              <label className="auth-field">
                <span>Email</span>
                <input
                  type="email"
                  className="auth-input"
                  placeholder="email@luxstay.vn"
                  value={authForm.email}
                  onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                  required
                  disabled={authMode === 'otp' && otpSent}
                />
              </label>

              {authMode === 'otp' && otpSent && (
                <label className="auth-field">
                  <span>Mã OTP (6 chữ số)</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    pattern="\d{6}"
                    className="auth-input"
                    placeholder="123456"
                    value={authForm.otp}
                    onChange={(e) => setAuthForm({ ...authForm, otp: e.target.value.replace(/\D/g, '') })}
                    required
                  />
                </label>
              )}

              {authMode === 'register' && (
                <label className="auth-field">
                  <span>Số điện thoại</span>
                  <input
                    type="tel"
                    className="auth-input"
                    placeholder="0901234567"
                    value={authForm.phone}
                    onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })}
                    required
                  />
                </label>
              )}

              {authMode !== 'otp' && (
                <label className="auth-field">
                  <span>Mật khẩu</span>
                  <input
                    type="password"
                    className="auth-input"
                    placeholder="••••••••"
                    value={authForm.password}
                    onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                    required
                  />
                </label>
              )}

              {authMode === 'register' && (
                <label className="auth-field">
                  <span>Xác nhận mật khẩu</span>
                  <input
                    type="password"
                    className="auth-input"
                    placeholder="Nhập lại mật khẩu"
                    value={authForm.confirmPassword}
                    onChange={(e) => setAuthForm({ ...authForm, confirmPassword: e.target.value })}
                    required
                  />
                </label>
              )}

              {otpNotice && (
                <div className="save-success-alert" style={{ marginBottom: 10 }}>
                  {otpNotice}
                </div>
              )}

              {authError && <div className="auth-error">{authError}</div>}

              <button type="submit" className="auth-submit" disabled={authLoading}>
                {authLoading
                  ? 'Đang xử lý...'
                  : authMode === 'otp'
                    ? (otpSent ? 'Xác nhận OTP' : 'Gửi mã OTP về email')
                    : authMode === 'login'
                      ? 'Đăng nhập'
                      : 'Tạo tài khoản'}
              </button>

              {authMode === 'otp' && otpSent && (
                <button
                  type="button"
                  style={{ marginTop: 8, background: 'none', border: 'none', color: 'var(--brand-primary)', cursor: 'pointer', fontSize: 13 }}
                  onClick={() => { setOtpSent(false); setOtpNotice(''); setAuthError(''); setAuthForm((prev) => ({ ...prev, otp: '' })); }}
                >
                  Đổi email hoặc gửi lại mã OTP
                </button>
              )}
            </form>
          </div>
        </AccessibleDialog>
      )}

      {!isHotelFlow && <nav className="tabbar" aria-label="Điều hướng chính">
        <button type="button" className={`tab ${activeNavTab === 'home' ? 'active' : ''}`} onClick={() => selectNavTab('home')} aria-current={activeNavTab === 'home' ? 'page' : undefined}>
          <Home aria-hidden="true" /><span>Trang chủ</span>
        </button>
        <button type="button" className={`tab ${activeNavTab === 'orders' ? 'active' : ''}`} onClick={() => selectNavTab('orders')} aria-current={activeNavTab === 'orders' ? 'page' : undefined}>
          <ClipboardList aria-hidden="true" /><span>Đơn hàng</span>
        </button>
        <button type="button" className={`tab ${activeNavTab === 'account' ? 'active' : ''}`} onClick={() => selectNavTab('account')} aria-current={activeNavTab === 'account' ? 'page' : undefined}>
          <UserRound aria-hidden="true" /><span>Tài khoản</span>
        </button>
      </nav>}
    </div>
  );
}
