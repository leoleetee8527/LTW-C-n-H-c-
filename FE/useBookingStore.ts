import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import axiosClient from '../api/axiosClient';
import type {
  IGame,
  IService,
  IRankTier,
  CalculatePriceResponse,
} from '../types';

// Kiểu dữ liệu cho từng tùy chọn phụ thêm (checkbox + giá trị người dùng nhập nếu có)
export interface CustomOptionSelectionItem {
  selected: boolean;
  inputValue: string;
}

// Định nghĩa toàn bộ State và Actions của Zustand Store dùng cho luồng đặt đơn cày rank
interface BookingState {
  selectedGame: IGame | null; // Tựa game đang chọn
  selectedService: IService | null; // Gói dịch vụ cày rank đang chọn
  startRankTier: IRankTier | null; // Bậc rank hiện tại
  targetRankTier: IRankTier | null; // Bậc rank mục tiêu
  customOptionsSelection: Record<string, CustomOptionSelectionItem>; // Map theo key của các tùy chọn thêm
  pricePreview: CalculatePriceResponse | null; // Kết quả báo giá trả về từ API /orders/calculate
  isCalculating: boolean; // Cờ loading khi đang gọi API tính giá
  calculationError: string | null; // Thông báo lỗi nếu chọn rank sai hoặc API lỗi

  setSelectedGame: (game: IGame | null) => void;
  setSelectedService: (service: IService | null) => void;
  setStartRankTier: (tier: IRankTier | null) => void;
  setTargetRankTier: (tier: IRankTier | null) => void;
  toggleCustomOption: (key: string, selected?: boolean) => void;
  setCustomOptionInput: (key: string, value: string) => void;
  calculatePricePreview: () => Promise<void>;
  resetBooking: () => void;
}

// Dùng Zustand + middleware persist để tự động lưu cấu hình đặt đơn vào localStorage ('booking-storage')
// Giúp người dùng không bị mất dữ liệu đã chọn khi chuyển trang sang /checkout hoặc tải lại trang (F5)
export const useBookingStore = create<BookingState>()(
  persist(
    (set, get) => ({
      selectedGame: null,
      selectedService: null,
      startRankTier: null,
      targetRankTier: null,
      customOptionsSelection: {},
      pricePreview: null,
      isCalculating: false,
      calculationError: null,

      // Khi đổi game mới -> reset toàn bộ dịch vụ, rank và giá của game cũ
      setSelectedGame: (game) => {
        set({
          selectedGame: game,
          selectedService: null,
          startRankTier: null,
          targetRankTier: null,
          customOptionsSelection: {},
          pricePreview: null,
          calculationError: null,
        });
      },

      // Khi chọn gói dịch vụ mới -> xóa tùy chọn cũ và tính lại giá ngay
      setSelectedService: (service) => {
        set({
          selectedService: service,
          customOptionsSelection: {},
          calculationError: null,
        });
        get().calculatePricePreview();
      },

      // Khi đổi rank hiện tại -> kiểm tra nếu rank đích đang chọn không còn cao hơn rank mới thì xóa rank đích
      setStartRankTier: (tier) => {
        set({ startRankTier: tier });
        const { targetRankTier } = get();
        if (tier && targetRankTier && targetRankTier.index <= tier.index) {
          set({
            targetRankTier: null,
            pricePreview: null,
            calculationError: 'Bậc rank đích phải cao hơn bậc rank hiện tại',
          });
          return;
        }
        get().calculatePricePreview();
      },

      // Khi đổi rank đích -> chỉ cho phép nếu index lớn hơn startRankTier.index
      setTargetRankTier: (tier) => {
        const { startRankTier } = get();
        if (tier && startRankTier && tier.index <= startRankTier.index) {
          set({
            calculationError: 'Bậc rank đích phải cao hơn bậc rank hiện tại',
            pricePreview: null,
          });
          return;
        }
        set({ targetRankTier: tier, calculationError: null });
        get().calculatePricePreview();
      },

      // Bật/tắt một tùy chọn phụ phí theo key, sau đó gọi API tính lại tổng tiền
      toggleCustomOption: (key, selected) => {
        set((state) => {
          const current = state.customOptionsSelection[key] || {
            selected: false,
            inputValue: '',
          };
          const nextSelected = selected !== undefined ? selected : !current.selected;
          return {
            customOptionsSelection: {
              ...state.customOptionsSelection,
              [key]: {
                ...current,
                selected: nextSelected,
              },
            },
          };
        });
        get().calculatePricePreview();
      },

      // Cập nhật nội dung khách nhập cho tùy chọn (đồng thời tự động đánh dấu selected = true)
      setCustomOptionInput: (key, value) => {
        set((state) => ({
          customOptionsSelection: {
            ...state.customOptionsSelection,
            [key]: {
              selected: true,
              inputValue: value,
            },
          },
        }));
      },

      // Gọi API Backend để tính giá xem trước (preview)
      calculatePricePreview: async () => {
        const {
          selectedService,
          startRankTier,
          targetRankTier,
          customOptionsSelection,
        } = get();

        // Chưa chọn đủ 3 thông tin bắt buộc thì xóa bảng giá tạm
        if (!selectedService || !startRankTier || !targetRankTier) {
          set({ pricePreview: null });
          return;
        }

        if (targetRankTier.index <= startRankTier.index) {
          set({
            pricePreview: null,
            calculationError: 'Bậc rank đích phải cao hơn bậc rank hiện tại',
          });
          return;
        }

        // Format customOptions array: Chuyển object map thành mảng chỉ gồm các tùy chọn đang được tích (selected: true)
        const selectedCustomOptionsList = Object.entries(customOptionsSelection)
          .filter(([, val]) => val.selected)
          .map(([k, val]) => ({
            key: k,
            inputValue: val.inputValue,
          }));

        set({ isCalculating: true, calculationError: null });
        try {
          const res = await axiosClient.post<CalculatePriceResponse>('/orders/calculate', {
            serviceId: selectedService._id,
            startRankTierId: startRankTier._id,
            targetRankTierId: targetRankTier._id,
            customOptions: selectedCustomOptionsList,
          });

          if (res.data.success) {
            set({ pricePreview: res.data, isCalculating: false, calculationError: null });
          }
        } catch (error: unknown) {
          const errMsg =
            (error as { response?: { data?: { message?: string } } })?.response?.data?.message ||
            'Không thể tính giá cày rank lúc này';
          set({
            pricePreview: null,
            isCalculating: false,
            calculationError: errMsg,
          });
        }
      },

      // Xóa sạch state đặt đơn sau khi đã tạo đơn thành công
      resetBooking: () => {
        set({
          selectedGame: null,
          selectedService: null,
          startRankTier: null,
          targetRankTier: null,
          customOptionsSelection: {},
          pricePreview: null,
          isCalculating: false,
          calculationError: null,
        });
      },
    }),
    {
      name: 'booking-storage', // Tên key lưu trong localStorage
    }
  )
);

export default useBookingStore;
