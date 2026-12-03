import mongoose, { Schema, type InferSchemaType, type Types } from "mongoose";

// Định nghĩa Schema cho collection "orders" trong MongoDB
export const orderSchema = new Schema(
  {
    // Mã đơn hàng duy nhất hiển thị cho khách & admin (tự động viết hoa)
    orderCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
    },
    // Mã giao dịch ngắn dùng làm nội dung chuyển khoản VietQR (VD: NAP <transferCode>)
    transferCode: {
      type: String,
      default: null,
    },
    // Khóa ngoại liên kết tới người đặt đơn (collection User)
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Người đặt đơn là bắt buộc"],
    },
    // Khóa ngoại liên kết tới gói dịch vụ cày rank (collection Service)
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: "Service",
      required: [true, "Dịch vụ là bắt buộc"],
    },
    // Bậc rank hiện tại của khách (collection RankTier)
    startRankTierId: {
      type: Schema.Types.ObjectId,
      ref: "RankTier",
      required: [true, "Bậc rank hiện tại là bắt buộc"],
    },
    // Bậc rank đích khách muốn cày tới (collection RankTier)
    targetRankTierId: {
      type: Schema.Types.ObjectId,
      ref: "RankTier",
      required: [true, "Bậc rank mong muốn là bắt buộc"],
    },
    // Danh sách các tùy chọn phụ phí đi kèm (VD: cày tốc hành, chơi tướng chỉ định...)
    customOptions: [
      {
        key: { type: String, required: true }, // Mã định danh tùy chọn
        name: { type: String, required: true }, // Tên hiển thị của tùy chọn
        percentage: { type: Number, default: 0 }, // % phụ phí cộng thêm vào hệ số giá
        inputValue: { type: String, default: "" }, // Giá trị khách nhập thêm (nếu có)
      },
    ],
    // Thông tin tài khoản game khách bàn giao để booster đăng nhập cày
    accountInfo: {
      inGameAccount: {
        type: String,
        required: [true, "Tài khoản game là bắt buộc"],
      },
      inGamePassword: {
        type: String,
        required: [true, "Mật khẩu game là bắt buộc"],
      },
      inGameServer: { type: String, default: "VN" }, // Máy chủ mặc định VN
      inGameName: { type: String, default: "" }, // Tên nhân vật trong game (IGN)
      note: { type: String, default: "" }, // Ghi chú thêm của khách (giờ chơi, tướng tủ...)
    },
    // Giá gốc (chưa nhân hệ số customOptions)
    basePrice: { type: Number, required: true },
    // Tổng tiền cuối cùng khách phải thanh toán (được tính lại ở Backend)
    totalPrice: { type: Number, required: true },
    // Phương thức thanh toán khách chọn
    paymentMethod: {
      type: String,
      enum: ["VIETQR", "MOCK_CARD"] as const,
      default: "VIETQR" as const,
    },
    // Trạng thái tiền: chờ thanh toán | đã thanh toán | đã hoàn tiền
    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "refunded"] as const,
      default: "pending" as const,
    },
    // Tiến độ xử lý đơn: chờ tiếp nhận | đang cày | hoàn thành | đã hủy
    orderStatus: {
      type: String,
      enum: ["pending", "in_progress", "completed", "canceled"] as const,
      default: "pending" as const,
    },
    // URL ảnh chụp màn hình bằng chứng hoàn thành (upload lên Cloudinary)
    proofImage: {
      type: String,
      default: null,
    },
    // Lý do hủy đơn do Admin nhập khi chuyển orderStatus sang "canceled"
    cancelReason: {
      type: String,
      default: null,
    },
    // Thông tin ngân hàng của khách & chứng từ hoàn tiền (khi đơn bị hủy)
    refundInfo: {
      bankName: { type: String, default: null },
      accountNumber: { type: String, default: null },
      accountHolder: { type: String, default: null },
      refundProof: { type: String, default: null }, // URL ảnh bill admin chuyển hoàn
      refundedAt: { type: Date, default: null }, // Thời điểm admin xác nhận hoàn tiền
    },
  },
  // Tự động thêm 2 trường createdAt và updatedAt
  { timestamps: true },
);

// Tự động suy luận kiểu TypeScript từ orderSchema để dùng cho type-checking
export type OrderSchemaType = InferSchemaType<typeof orderSchema>;
export type IOrder = OrderSchemaType & { _id: Types.ObjectId };
export type IAccountInfo = NonNullable<OrderSchemaType["accountInfo"]>;

// Khởi tạo và export Model "Order"
export const Order = mongoose.model("Order", orderSchema);
export default Order;
