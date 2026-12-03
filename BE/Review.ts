import mongoose, { Schema, type InferSchemaType, type Types } from 'mongoose';

// Định nghĩa Schema cho collection "reviews" (đánh giá của khách sau khi hoàn thành đơn)
export const reviewSchema = new Schema(
  {
    // Người gửi đánh giá (tham chiếu tới User)
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    // Dịch vụ được đánh giá (tham chiếu tới Service)
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: 'Service',
      required: true
    },
    // Đơn hàng gắn với đánh giá này - unique: true đảm bảo ở tầng DB mỗi đơn chỉ có tối đa 1 review
    orderId: {
      type: Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      unique: true
    },
    // Số sao đánh giá (giới hạn từ 1 đến 5)
    rating: {
      type: Number,
      required: [true, 'Số sao là bắt buộc'],
      min: 1,
      max: 5
    },
    // Nội dung nhận xét (tự động cắt khoảng trắng 2 đầu bằng trim: true)
    comment: {
      type: String,
      required: [true, 'Bình luận không được để trống'],
      trim: true
    }
  },
  // Tự động thêm createdAt và updatedAt
  { timestamps: true }
);

// Suy luận kiểu TypeScript từ schema
export type ReviewSchemaType = InferSchemaType<typeof reviewSchema>;
export type IReview = ReviewSchemaType & { _id: Types.ObjectId };

// Khởi tạo và export Model "Review"
export const Review = mongoose.model('Review', reviewSchema);
export default Review;
