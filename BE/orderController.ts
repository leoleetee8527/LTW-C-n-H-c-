import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { Order } from '../models/Order.js';
import { Service } from '../models/Service.js';
import { PriceCalculator } from '../utils/calculatePrice.js';
import { VietQRService } from '../utils/vietqr.js';
import { CloudinaryService } from '../config/cloudinary.js';
import type {
  CalculatePriceRequestBody,
  CreateOrderRequestBody,
  RefundInfoRequestBody,
  UpdateOrderStatusRequestBody,
  ConfirmRefundRequestBody,
  OrderStatus,
  PaymentStatus
} from '../types/index.js';

export class OrderController {
  // Helper trích xuất ID dạng chuỗi:
  // Nếu trường khóa ngoại đã được .populate() thành object { _id, ... } thì lấy _id, ngược lại ép thẳng String
  private static extractIdString(idOrObj: unknown): string {
    if (idOrObj && typeof idOrObj === 'object' && '_id' in idOrObj) {
      return String((idOrObj as { _id: unknown })._id);
    }
    return String(idOrObj);
  }

  /**
   * [PUBLIC] Tính giá xem trước (preview) trước khi khách xác nhận đặt đơn
   */
  public static async calculateOrderPrice(
    req: Request<Record<string, never>, unknown, CalculatePriceRequestBody>,
    res: Response,
    _next: NextFunction
  ): Promise<void> {
    try {
      const {
        serviceId,
        startRankTierId,
        targetRankTierId,
        customOptions
      } = req.body;

      // Kiểm tra bắt buộc đủ dịch vụ, rank đầu và rank đích
      if (!serviceId || !startRankTierId || !targetRankTierId) {
        res.status(400).json({
          success: false,
          message: 'serviceId, startRankTierId và targetRankTierId là bắt buộc'
        });
        return;
      }

      // Gọi tiện ích PriceCalculator để tính giá gốc, hệ số nhân và tổng tiền từ DB
      const priceResult = await PriceCalculator.calculate({
        serviceId,
        startRankTierId,
        targetRankTierId,
        customOptions
      });

      res.status(200).json({
        success: true,
        basePrice: priceResult.basePrice,
        multiplier: priceResult.multiplier,
        totalPrice: priceResult.totalPrice,
        appliedOptions: priceResult.appliedOptions
      });
    } catch (error) {
      // Lỗi nghiệp vụ (VD: rank đích <= rank hiện tại) trả về 400 kèm message
      res.status(400).json({
        success: false,
        message: (error as Error).message
      });
    }
  }

  /**
   * [CLIENT] Tạo đơn hàng mới và sinh mã VietQR thanh toán
   */
  public static async createOrder(
    req: Request<Record<string, never>, unknown, CreateOrderRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    // 1. Kiểm tra đăng nhập ngay đầu hàm (trước try/catch) để trả sớm 401 nếu chưa có req.user
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: 'Chưa đăng nhập'
      });
      return;
    }
    try {
      const {
        serviceId,
        startRankTierId,
        targetRankTierId,
        customOptions,
        accountInfo,
        paymentMethod
      } = req.body;

      // 2. Validate thông tin dịch vụ & bậc rank
      if (!serviceId || !startRankTierId || !targetRankTierId) {
        res.status(400).json({
          success: false,
          message: 'serviceId, startRankTierId và targetRankTierId là bắt buộc'
        });
        return;
      }

      // 3. Validate thông tin tài khoản game bàn giao
      if (
        !accountInfo ||
        !accountInfo.inGameAccount ||
        !accountInfo.inGamePassword
      ) {
        res.status(400).json({
          success: false,
          message: 'Tài khoản và mật khẩu game là bắt buộc'
        });
        return;
      }

      // 4. Recalculate price strictly on backend:
      // Luôn tính lại giá ở Backend từ dữ liệu DB, KHÔNG tin giá tiền gửi từ Frontend (chống sửa request/gian lận giá)
      const priceResult = await PriceCalculator.calculate({
        serviceId,
        startRankTierId,
        targetRankTierId,
        customOptions
      });

      // 5. Generate unique orderCode: Thử sinh tối đa 10 lần để đảm bảo không trùng mã đơn trong DB
      // Dùng Order.exists({ orderCode }) thay vì findOne để tối ưu hiệu năng (chỉ kiểm tra tồn tại, không tải toàn bộ document)
      let orderCode = VietQRService.generateOrderCode();
      let isUnique = false;
      let attempts = 0;
      while (!isUnique && attempts < 10) {
        const existing = await Order.exists({ orderCode });
        if (!existing) {
          isUnique = true;
        } else {
          orderCode = VietQRService.generateOrderCode();
          attempts++;
        }
      }

      // 6. Generate random transferCode (e.g. d6yc33) and transferMessage (e.g. NAP d6yc33)
      // Tạo mã nội dung chuyển khoản riêng để đối soát giao dịch VietQR
      const transferCode = VietQRService.generateTransferCode();
      const transferMessage = `NAP ${transferCode}`;
      const bankConfig = VietQRService.getBankConfig();

      // 7. Lưu đơn hàng mới vào MongoDB với trạng thái khởi tạo là pending
      const newOrder = await Order.create({
        orderCode,
        transferCode,
        userId: req.user.id,
        serviceId,
        startRankTierId,
        targetRankTierId,
        customOptions: priceResult.appliedOptions || [],
        accountInfo: {
          inGameAccount: accountInfo.inGameAccount.trim(),
          inGamePassword: accountInfo.inGamePassword, // Không trim mật khẩu để giữ nguyên ký tự người dùng nhập
          inGameServer: accountInfo.inGameServer ? accountInfo.inGameServer.trim() : 'VN',
          inGameName: accountInfo.inGameName ? accountInfo.inGameName.trim() : '',
          note: accountInfo.note ? accountInfo.note.trim() : ''
        },
        basePrice: priceResult.basePrice,
        totalPrice: priceResult.totalPrice,
        paymentMethod: paymentMethod || 'VIETQR',
        paymentStatus: 'pending',
        orderStatus: 'pending'
      });

      // 8. Tạo URL ảnh QR VietQR kèm sẵn số tiền và nội dung chuyển khoản
      const qrUrl = VietQRService.generateVietQRUrl(transferMessage, newOrder.totalPrice);

      // 9. Trả về HTTP 201 (Created) kèm thông tin QR và ngân hàng để Frontend hiển thị ngay
      res.status(201).json({
        success: true,
        message: 'Tạo đơn hàng thành công',
        order: {
          _id: newOrder._id.toString(),
          orderCode: newOrder.orderCode,
          transferCode,
          transferMessage,
          totalPrice: newOrder.totalPrice,
          paymentStatus: newOrder.paymentStatus,
          orderStatus: newOrder.orderStatus,
          qrUrl,
          bankInfo: {
            bankName: bankConfig.bankName,
            accountNumber: bankConfig.accountNo,
            accountHolder: bankConfig.accountName,
            branch: bankConfig.branch
          }
        }
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * [CLIENT] Lấy danh sách đơn hàng của chính user đang đăng nhập
   */
  public static async getMyOrders(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: 'Chưa đăng nhập'
        });
        return;
      }

      // Lọc theo userId hiện tại, populate tên dịch vụ và bậc rank, sắp xếp đơn mới nhất lên đầu
      const orders = await Order.find({ userId: req.user.id })
        .populate('serviceId', 'name thumbnail')
        .populate('startRankTierId', 'name index costToNext')
        .populate('targetRankTierId', 'name index')
        .sort({ createdAt: -1 });

      // Gắn thêm thông tin ngân hàng & link QR cho từng đơn (phòng trường hợp khách muốn thanh toán lại đơn pending)
      const bankConfig = VietQRService.getBankConfig();
      const ordersWithQR = orders.map((order) => {
        const obj = order.toObject(); // Chuyển Mongoose Document sang plain JS object để spread thêm thuộc tính
        const transferCode = order.transferCode || order.orderCode.toLowerCase();
        const transferMessage = `NAP ${transferCode}`;
        return {
          ...obj,
          transferCode,
          transferMessage,
          bankInfo: {
            bankName: bankConfig.bankName,
            accountNumber: bankConfig.accountNo,
            accountHolder: bankConfig.accountName,
            branch: bankConfig.branch
          },
          qrUrl: VietQRService.generateVietQRUrl(transferMessage, order.totalPrice)
        };
      });

      res.status(200).json({
        success: true,
        count: orders.length,
        orders: ordersWithQR
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * [CLIENT] Tra cứu nhanh ObjectId (_id) của đơn hàng từ mã orderCode (VD: dùng để điều hướng sang /orders/:id)
   */
  public static async getOrderIdbyOrderCode(
    req: Request<{ orderCode: string }>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { orderCode } = req.params;
      // Chuẩn hóa orderCode sang chữ hoa (khớp với uppercase: true ở Schema) và chỉ select trường _id cho nhẹ
      const order = await Order.findOne({ orderCode: orderCode.toUpperCase() }).select('_id');
      if (!order) {
        res.status(404).json({
          success: false,
          message: 'Không tìm thấy đơn hàng'
        });
        return;
      }
      res.status(200).json({
        success: true,
        orderId: order._id
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * [CLIENT / ADMIN] Lấy chi tiết 1 đơn hàng theo ID
   */
  public static async getOrderById(
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: 'Chưa đăng nhập'
        });
        return;
      }

      const { id } = req.params;
      // Tìm đơn và populate đầy đủ thông tin user, dịch vụ, bậc rank
      const order = await Order.findById(id)
        .populate('userId', 'name email phoneNumber')
        .populate('serviceId', 'name thumbnail')
        .populate('startRankTierId', 'name index costToNext')
        .populate('targetRankTierId', 'name index');

      if (!order) {
        res.status(404).json({
          success: false,
          message: 'Không tìm thấy đơn hàng'
        });
        return;
      }

      // Vì order.userId vừa được .populate(), phải dùng extractIdString để lấy lại chuỗi _id
      const orderUserId = OrderController.extractIdString(order.userId);

      // Authorization: client can only view their own order
      // Phân quyền (chống IDOR): Chỉ Admin hoặc chính chủ đơn hàng mới được xem chi tiết
      if (req.user.role !== 'admin' && orderUserId !== req.user.id) {
        res.status(403).json({
          success: false,
          message: 'Bạn không có quyền xem thông tin đơn hàng này'
        });
        return;
      }

      const bankConfig = VietQRService.getBankConfig();
      const transferCode = order.transferCode || order.orderCode.toLowerCase();
      const transferMessage = `NAP ${transferCode}`;
      const qrUrl = VietQRService.generateVietQRUrl(transferMessage, order.totalPrice);

      res.status(200).json({
        success: true,
        order: {
          ...order.toObject(),
          transferCode,
          transferMessage,
          bankInfo: {
            bankName: bankConfig.bankName,
            accountNumber: bankConfig.accountNo,
            accountHolder: bankConfig.accountName,
            branch: bankConfig.branch
          },
          qrUrl
        }
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * [PUBLIC] Kiểm tra nhanh trạng thái thanh toán (phục vụ QR polling trên Frontend)
   */
  public static async getPaymentStatus(
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { id } = req.params;
      let order = null;
      // Hỗ trợ tìm linh hoạt: nếu id đúng định dạng ObjectId thì tìm theo _id, nếu không thì tìm theo orderCode
      // Chỉ .select(...) 4 trường cần thiết để KHÔNG làm lộ thông tin tài khoản game vì đây là route public
      if (mongoose.Types.ObjectId.isValid(id)) {
        order = await Order.findById(id).select('paymentStatus orderStatus orderCode totalPrice');
      }
      if (!order) {
        order = await Order.findOne({ orderCode: id.toUpperCase() }).select(
          'paymentStatus orderStatus orderCode totalPrice'
        );
      }

      if (!order) {
        res.status(404).json({
          success: false,
          message: 'Không tìm thấy đơn hàng'
        });
        return;
      }

      res.status(200).json({
        success: true,
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        orderCode: order.orderCode,
        totalPrice: order.totalPrice
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * [CLIENT] Gửi thông tin tài khoản ngân hàng nhận tiền hoàn (khi đơn đã bị hủy)
   */
  public static async updateRefundInfo(
    req: Request<{ id: string }, unknown, RefundInfoRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: 'Chưa đăng nhập'
        });
        return;
      }

      const { id } = req.params;
      const { bankName, accountNumber, accountHolder } = req.body;

      // Kiểm tra bắt buộc đủ 3 thông tin ngân hàng
      if (!bankName || !accountNumber || !accountHolder) {
        res.status(400).json({
          success: false,
          message: 'Tên ngân hàng, số tài khoản và tên chủ tài khoản là bắt buộc'
        });
        return;
      }

      const order = await Order.findById(id);
      if (!order) {
        res.status(404).json({
          success: false,
          message: 'Không tìm thấy đơn hàng'
        });
        return;
      }

      // Kiểm tra quyền: chỉ chính chủ đơn hàng hoặc admin mới được cập nhật thông tin hoàn tiền
      if (req.user.role !== 'admin' && OrderController.extractIdString(order.userId) !== req.user.id) {
        res.status(403).json({
          success: false,
          message: 'Bạn không có quyền thao tác trên đơn hàng này'
        });
        return;
      }

      // Ràng buộc nghiệp vụ: chỉ cho gửi STK hoàn tiền khi đơn đã bị hủy ('canceled')
      if (order.orderStatus !== 'canceled') {
        res.status(400).json({
          success: false,
          message: 'Chỉ có thể gửi thông tin hoàn tiền khi đơn hàng đã bị hủy'
        });
        return;
      }

      // Giữ nguyên các field có sẵn trong refundInfo (như refundProof/refundedAt nếu có) và cập nhật thông tin STK
      order.refundInfo = {
        ...order.refundInfo,
        bankName: bankName.trim(),
        accountNumber: accountNumber.trim(),
        accountHolder: accountHolder.trim().toUpperCase() // Chuẩn hóa tên chủ tài khoản in hoa
      };

      await order.save();

      res.status(200).json({
        success: true,
        message: 'Gửi thông tin hoàn tiền thành công',
        order
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * [ADMIN] Lấy toàn bộ đơn hàng trên hệ thống (hỗ trợ lọc trạng thái & phân trang)
   */
  public static async getAllOrders(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { status, paymentStatus, page, limit } = req.query;

      // Xây dựng bộ lọc động theo trạng thái đơn và trạng thái thanh toán
      const query: Record<string, unknown> = {};
      if (status) {
        query.orderStatus = status;
      }
      if (paymentStatus) {
        query.paymentStatus = paymentStatus;
      }

      // Tính toán phân trang (đảm bảo page và limit tối thiểu là 1)
      const pageNumber = Math.max(1, parseInt((page as string) || '1', 10));
      const pageSize = Math.max(1, parseInt((limit as string) || '10', 10));
      const skip = (pageNumber - 1) * pageSize;

      // Chạy song song 2 truy vấn: đếm tổng số đơn và lấy danh sách đơn của trang hiện tại bằng Promise.all
      const [total, orders] = await Promise.all([
        Order.countDocuments(query),
        Order.find(query)
          .populate('userId', 'name email phoneNumber')
          .populate('serviceId', 'name thumbnail')
          .populate('startRankTierId', 'name index')
          .populate('targetRankTierId', 'name index')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(pageSize)
      ]);

      const bankConfig = VietQRService.getBankConfig();
      const ordersWithQR = orders.map((order) => {
        const obj = order.toObject();
        const transferCode = order.transferCode || order.orderCode.toLowerCase();
        const transferMessage = `NAP ${transferCode}`;
        return {
          ...obj,
          transferCode,
          transferMessage,
          bankInfo: {
            bankName: bankConfig.bankName,
            accountNumber: bankConfig.accountNo,
            accountHolder: bankConfig.accountName,
            branch: bankConfig.branch
          },
          qrUrl: VietQRService.generateVietQRUrl(transferMessage, order.totalPrice)
        };
      });

      res.status(200).json({
        success: true,
        count: orders.length,
        total,
        page: pageNumber,
        totalPages: Math.ceil(total / pageSize),
        orders: ordersWithQR
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * [ADMIN] Cập nhật trạng thái đơn hàng, upload ảnh bằng chứng hoàn thành hoặc nhập lý do hủy
   */
  public static async updateOrderStatus(
    req: Request<{ id: string }, unknown, UpdateOrderStatusRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { id } = req.params;
      const { orderStatus, cancelReason } = req.body;
      let { proofImage } = req.body;

      // Kiểm tra giá trị orderStatus hợp lệ theo enum
      const validStatuses: OrderStatus[] = ['pending', 'in_progress', 'completed', 'canceled'];
      if (!orderStatus || !validStatuses.includes(orderStatus)) {
        res.status(400).json({
          success: false,
          message: 'Trạng thái đơn hàng không hợp lệ (pending, in_progress, completed, canceled)'
        });
        return;
      }

      const order = await Order.findById(id);
      if (!order) {
        res.status(404).json({
          success: false,
          message: 'Không tìm thấy đơn hàng'
        });
        return;
      }

      // Nếu Admin upload file ảnh trực tiếp (qua Multer -> req.file), đẩy buffer lên Cloudinary thư mục 'proofs'
      if (req.file) {
        proofImage = await CloudinaryService.uploadToCloudinary(req.file.buffer, 'proofs');
      }

      order.orderStatus = orderStatus;

      // Khi đơn chuyển sang hoàn thành: lưu ảnh bằng chứng (nếu có) và tự động đánh dấu đã thanh toán nếu đang pending
      if (orderStatus === 'completed') {
        if (proofImage) {
          order.proofImage = proofImage;
        }
        if (order.paymentStatus === 'pending') {
          order.paymentStatus = 'paid';
        }
      }

      // Khi đơn bị hủy: lưu lý do hủy từ Admin
      if (orderStatus === 'canceled' && cancelReason) {
        order.cancelReason = cancelReason.trim();
      }

      await order.save();

      res.status(200).json({
        success: true,
        message: 'Cập nhật trạng thái đơn hàng thành công',
        order
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * [ADMIN] Xác nhận đã chuyển khoản hoàn tiền cho khách & lưu ảnh bill (refundProof)
   */
  public static async confirmRefund(
    req: Request<{ id: string }, unknown, ConfirmRefundRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { id } = req.params;
      let { refundProof } = req.body;

      const order = await Order.findById(id);
      if (!order) {
        res.status(404).json({
          success: false,
          message: 'Không tìm thấy đơn hàng'
        });
        return;
      }

      // Nếu Admin đính kèm file ảnh bill chuyển khoản, upload lên Cloudinary thư mục 'refunds'
      if (req.file) {
        refundProof = await CloudinaryService.uploadToCloudinary(req.file.buffer, 'refunds');
      }

      // Cập nhật trạng thái thanh toán thành 'refunded' và đảm bảo orderStatus là 'canceled'
      order.paymentStatus = 'refunded' as PaymentStatus;
      if (order.orderStatus !== 'canceled') {
        order.orderStatus = 'canceled';
      }
      order.refundInfo = {
        ...order.refundInfo,
        refundProof: refundProof || order.refundInfo?.refundProof || null,
        refundedAt: new Date() // Ghi nhận mốc thời gian hoàn tiền
      };

      await order.save();

      res.status(200).json({
        success: true,
        message: 'Xác nhận hoàn tiền cho khách thành công',
        order
      });
    } catch (error) {
      next(error);
    }
  }
}

export default OrderController;
