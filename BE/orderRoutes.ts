import { Router } from 'express';
import { OrderController } from '../controllers/orderController.js';
import { AuthMiddleware } from '../middlewares/authMiddleware.js';

const router = Router();

// --- CÁC ROUTE CÔNG KHAI (PUBLIC) ---
// Public price preview calculation: Tính giá xem trước dựa trên gói dịch vụ, bậc rank và tùy chọn
router.post('/calculate', OrderController.calculateOrderPrice);

// Public order payment status check (for QR polling): Frontend gọi định kỳ để kiểm tra đã thanh toán chưa
router.get('/:id/payment-status', OrderController.getPaymentStatus);

// --- CÁC ROUTE CẦN ĐĂNG NHẬP (PROTECTED - qua AuthMiddleware.verifyToken) ---
// Tạo đơn hàng mới
router.post('/', AuthMiddleware.verifyToken, OrderController.createOrder);

// Lấy danh sách đơn của user hiện tại (QUAN TRỌNG: phải đặt TRƯỚC route '/:id' để Express không hiểu nhầm 'my-orders' là :id)
router.get('/my-orders', AuthMiddleware.verifyToken, OrderController.getMyOrders);

// Xem chi tiết 1 đơn hàng theo ID (kiểm tra quyền chính chủ hoặc admin trong controller)
router.get('/:id', AuthMiddleware.verifyToken, OrderController.getOrderById);

// Tra cứu nhanh orderId (_id) từ mã đơn hàng orderCode (chỉ lấy _id, yêu cầu đăng nhập)
router.get('/order-code/:orderCode', AuthMiddleware.verifyToken, OrderController.getOrderIdbyOrderCode);

// Khách hàng gửi thông tin tài khoản ngân hàng nhận hoàn tiền khi đơn đã bị hủy
router.patch('/:id/refund-info', AuthMiddleware.verifyToken, OrderController.updateRefundInfo);

export default router;
