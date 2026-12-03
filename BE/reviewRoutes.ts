import { Router } from 'express';
import { ReviewController } from '../controllers/reviewController.js';
import { AuthMiddleware } from '../middlewares/authMiddleware.js';

const router = Router();

// Public reviews listing: Ai cũng có thể xem danh sách đánh giá (hỗ trợ lọc ?serviceId=...)
router.get('/', ReviewController.getReviews);

// Client submit review for completed order: Chỉ user đã đăng nhập mới được gửi đánh giá
router.post('/', AuthMiddleware.verifyToken, ReviewController.createReview);

export default router;
