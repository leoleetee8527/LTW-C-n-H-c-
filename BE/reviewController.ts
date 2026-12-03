import type { Request, Response, NextFunction } from 'express';
import { Review } from '../models/Review.js';
import { Order } from '../models/Order.js';
import type { CreateReviewRequestBody } from '../types/index.js';

export class ReviewController {
  // Helper trích xuất chuỗi ID an toàn:
  // Nếu trường đã được .populate() thành object { _id, ... } thì lấy _id, ngược lại ép thẳng sang String
  private static extractIdString(idOrObj: unknown): string {
    if (idOrObj && typeof idOrObj === 'object' && '_id' in idOrObj) {
      return String((idOrObj as { _id: unknown })._id);
    }
    return String(idOrObj);
  }

  /**
   * [PUBLIC] Lấy danh sách đánh giá (hỗ trợ lọc theo ?serviceId=...)
   */
  public static async getReviews(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { serviceId } = req.query;

      // Xây dựng bộ lọc động: nếu có serviceId trên query thì lọc theo dịch vụ đó
      const query: Record<string, unknown> = {};
      if (serviceId) {
        query.serviceId = serviceId;
      }

      // Populate chỉ lấy 'name' của User (tránh lộ email/SĐT) và 'name thumbnail' của Service
      // Sắp xếp đánh giá mới nhất lên đầu (-1)
      const reviews = await Review.find(query)
        .populate('userId', 'name')
        .populate('serviceId', 'name thumbnail')
        .sort({ createdAt: -1 });

      res.status(200).json({
        success: true,
        count: reviews.length,
        reviews
      });
    } catch (error) {
      // Đẩy lỗi về middleware xử lý lỗi tập trung của Express
      next(error);
    }
  }

  /**
   * [CLIENT] Gửi đánh giá mới cho một đơn hàng đã hoàn thành
   */
  public static async createReview(
    req: Request<Record<string, never>, unknown, CreateReviewRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      // 1. Kiểm tra người dùng đã đăng nhập chưa (req.user do AuthMiddleware gắn vào)
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: 'Chưa đăng nhập'
        });
        return;
      }

      const { orderId, serviceId, rating, comment } = req.body;

      // 2. Kiểm tra dữ liệu đầu vào bắt buộc (lưu ý dùng rating === undefined vì rating có thể là số 0)
      if (!orderId || !serviceId || rating === undefined || !comment) {
        res.status(400).json({
          success: false,
          message: 'orderId, serviceId, rating và comment là bắt buộc'
        });
        return;
      }

      // 3. Kiểm tra số sao hợp lệ từ 1 đến 5
      const numRating = Number(rating);
      if (isNaN(numRating) || numRating < 1 || numRating > 5) {
        res.status(400).json({
          success: false,
          message: 'Số sao đánh giá phải từ 1 đến 5 sao'
        });
        return;
      }

      // 4. Tìm đơn hàng trong DB để xác minh tồn tại và quyền sở hữu
      const order = await Order.findById(orderId);
      if (!order) {
        res.status(404).json({
          success: false,
          message: 'Không tìm thấy đơn hàng'
        });
        return;
      }

      // 5. Phân quyền: Chỉ chính chủ đơn hàng mới được phép đánh giá đơn đó (chống IDOR)
      if (ReviewController.extractIdString(order.userId) !== req.user.id) {
        res.status(403).json({
          success: false,
          message: 'Bạn không có quyền đánh giá đơn hàng của người khác'
        });
        return;
      }

      // 6. Ràng buộc nghiệp vụ: Chỉ cho phép đánh giá khi đơn đã hoàn tất (completed)
      if (order.orderStatus !== 'completed') {
        res.status(400).json({
          success: false,
          message: 'Chỉ có thể đánh giá đơn hàng khi đã hoàn tất (completed)'
        });
        return;
      }

      // 7. Tránh đánh giá trùng lặp: Mỗi đơn hàng chỉ được đánh giá 1 lần (kết hợp unique index ở Model)
      const existingReview = await Review.findOne({ orderId });
      if (existingReview) {
        res.status(400).json({
          success: false,
          message: 'Đơn hàng này đã được đánh giá trước đó'
        });
        return;
      }

      // 8. Lưu đánh giá vào DB (lấy userId từ req.user.id chứ không tin dữ liệu client gửi)
      const review = await Review.create({
        userId: req.user.id,
        serviceId,
        orderId,
        rating: numRating,
        comment: comment.trim()
      });

      res.status(201).json({
        success: true,
        message: 'Gửi đánh giá thành công',
        review
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * [ADMIN] Xóa một đánh giá theo ID
   */
  public static async deleteReview(
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { id } = req.params;

      // Tìm và xóa trực tiếp 1 bản ghi trong MongoDB
      const review = await Review.findByIdAndDelete(id);
      if (!review) {
        res.status(404).json({
          success: false,
          message: 'Không tìm thấy đánh giá cần xóa'
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: 'Đã xóa đánh giá thành công'
      });
    } catch (error) {
      next(error);
    }
  }
}

export default ReviewController;
