# Tài Liệu Ôn Tập Vấn Đáp Cuối Kì — Phần Backend (`BE/`)

> Tài liệu này giải thích chi tiết kiến trúc, từng file, từng hàm và các câu hỏi vấn đáp thường gặp cho 6 file trong thư mục `BE/` (hệ thống đặt dịch vụ cày rank game — sử dụng **Node.js + Express + TypeScript + Mongoose + VietQR + Cloudinary**).

---

## 1. Tổng Quan Kiến Trúc & Danh Sách File

Phần code trong `BE/` tuân theo mô hình **MVC (Model – Controller – Route)** cho 2 module chính là **Đơn hàng (`Order`)** và **Đánh giá (`Review`)**:

| Thành phần | File | Vai trò chính |
| :--- | :--- | :--- |
| **Model** | [`Order.ts`](file:///d:/LTW%20cần%20học/BE/Order.ts) | Định nghĩa cấu trúc dữ liệu (Schema) và kiểu TypeScript cho bảng `Order` trong MongoDB |
| **Controller** | [`orderController.ts`](file:///d:/LTW%20cần%20học/BE/orderController.ts) | Xử lý toàn bộ nghiệp vụ đơn hàng: tính giá, tạo đơn + VietQR, xem đơn, polling thanh toán, hoàn tiền, admin cập nhật trạng thái |
| **Route** | [`orderRoutes.ts`](file:///d:/LTW%20cần%20học/BE/orderRoutes.ts) | Khai báo các API endpoint phía người dùng cho `/orders` và gắn middleware xác thực JWT |
| **Model** | [`Review.ts`](file:///d:/LTW%20cần%20học/BE/Review.ts) | Định nghĩa Schema và kiểu TypeScript cho bảng `Review` (đánh giá sau khi hoàn thành đơn) |
| **Controller** | [`reviewController.ts`](file:///d:/LTW%20cần%20học/BE/reviewController.ts) | Xử lý lấy danh sách đánh giá, tạo đánh giá mới (có kiểm tra điều kiện chặt chẽ) và xóa đánh giá |
| **Route** | [`reviewRoutes.ts`](file:///d:/LTW%20cần%20học/BE/reviewRoutes.ts) | Khai báo các API endpoint cho `/reviews` |

> **Lưu ý khi thầy cô hỏi về các hàm Admin:** Trong `orderController.ts` có `getAllOrders`, `updateOrderStatus`, `confirmRefund` và trong `reviewController.ts` có `deleteReview`, nhưng chúng không nằm trong `orderRoutes.ts` hay `reviewRoutes.ts` mà thường được gắn vào file route riêng cho admin (ví dụ `/api/admin/orders/...` và `/api/admin/reviews/:id`, nơi kiểm tra thêm middleware phân quyền `admin`).

### Sơ đồ vòng đời một đơn hàng (Order Lifecycle)

```mermaid
stateDiagram-v2
    [*] --> pending: Khách đặt đơn (createOrder)
    pending --> in_progress: Admin nhận đơn & giao Booster
    in_progress --> completed: Admin hoàn thành + upload proofImage\n(paymentStatus pending -> paid)
    pending --> canceled: Admin hủy đơn + cancelReason
    in_progress --> canceled: Admin hủy đơn + cancelReason
    canceled --> canceled: Khách gửi STK hoàn tiền (updateRefundInfo)\n-> Admin xác nhận đã chuyển (confirmRefund -> refunded)
    completed --> [*]: Khách gửi đánh giá (createReview)
```

---

## 2. Giải Thích Chi Tiết Từng File

### 2.1. [`Order.ts`](file:///d:/LTW%20cần%20học/BE/Order.ts) — Mongoose Model cho Đơn Hàng

File này định nghĩa `orderSchema` với tùy chọn `{ timestamps: true }` (Mongoose tự động tạo và cập nhật 2 trường `createdAt` và `updatedAt`).

#### Các nhóm trường dữ liệu quan trọng:
1. **Mã định danh & thanh toán (D5–D14):**
   - `orderCode`: `String`, `required`, `unique: true`, `uppercase: true` — mã đơn duy nhất hiển thị cho người dùng (ví dụ `#ORD...`), tự động viết hoa.
   - `transferCode`: `String`, `default: null` — mã ngắn ngẫu nhiên dùng để tạo nội dung chuyển khoản VietQR (`NAP <transferCode>`), giúp đối soát giao dịch ngân hàng.
2. **Các khóa ngoại liên kết (References) (D15–D34):**
   - `userId` (`ref: "User"`), `serviceId` (`ref: "Service"`), `startRankTierId` (`ref: "RankTier"`), `targetRankTierId` (`ref: "RankTier"`).
   - Tất cả đều dùng `Schema.Types.ObjectId` và có `required: [true, "..."]` kèm thông báo lỗi tiếng Việt. Nhờ `ref`, khi truy vấn có thể dùng `.populate()` để lấy luôn thông tin `name`, `email`, `thumbnail`... từ collection tương ứng.
3. **Tùy chọn thêm `customOptions` (D35–D42):**
   - Mảng các sub-document gồm `key`, `name`, `percentage` (phần trăm phụ phí, mặc định `0`), `inputValue` (giá trị khách nhập thêm, ví dụ tướng tủ).
4. **Thông tin tài khoản game `accountInfo` (D43–D55):**
   - `inGameAccount` (bắt buộc), `inGamePassword` (bắt buộc), `inGameServer` (mặc định `"VN"`), `inGameName`, `note`.
5. **Giá & Trạng thái (D56–D72):**
   - `basePrice`, `totalPrice`: kiểu `Number`, bắt buộc.
   - `paymentMethod`: enum `["VIETQR", "MOCK_CARD"]`, mặc định `"VIETQR"`.
   - `paymentStatus`: enum `["pending", "paid", "refunded"]`, mặc định `"pending"`.
   - `orderStatus`: enum `["pending", "in_progress", "completed", "canceled"]`, mặc định `"pending"`.
6. **Bằng chứng, hủy đơn & hoàn tiền (D73–D87):**
   - `proofImage`: đường dẫn ảnh chụp màn hình hoàn thành đơn (Cloudinary URL).
   - `cancelReason`: lý do hủy đơn do admin nhập.
   - `refundInfo`: object lồng nhau lưu `bankName`, `accountNumber`, `accountHolder`, `refundProof` (ảnh bill hoàn tiền), `refundedAt` (`Date`).
7. **Export TypeScript (D92–D97):**
   - Dùng `InferSchemaType<typeof orderSchema>` để tự động suy ra kiểu TypeScript từ Mongoose schema (tránh phải viết lặp interface thủ công), tạo `OrderSchemaType`, `IOrder`, `IAccountInfo` và model `Order`.

---

### 2.2. [`orderController.ts`](file:///d:/LTW%20cần%20học/BE/orderController.ts) — Xử Lý Nghiệp Vụ Đơn Hàng

Class `OrderController` chứa các phương thức `static async` theo chuẩn Express `(req, res, next)`.

#### Helper nội bộ: `extractIdString(idOrObj)` (D19–D24)
- **Mục đích:** Khi một document đã được `.populate('userId', ...)` thì `order.userId` là một object chứa `_id`, còn khi chưa populate thì `order.userId` là `ObjectId`. Hàm này kiểm tra nếu có `_id` bên trong thì lấy `String(idOrObj._id)`, ngược lại ép `String(idOrObj)`. Giúp so sánh ID chủ sở hữu an toàn ở mọi nơi.

#### 1) `calculateOrderPrice` — Tính giá xem trước (D26–D67)
- **Input (`req.body`):** `serviceId`, `startRankTierId`, `targetRankTierId`, `customOptions`.
- **Xử lý:** Kiểm tra thiếu 3 ID bắt buộc thì trả HTTP `400`. Gọi `PriceCalculator.calculate(...)` để tính toán `basePrice`, `multiplier`, `totalPrice`, `appliedOptions`.
- **Output:** HTTP `200` trả về bảng giá chi tiết cho Frontend hiển thị trước khi đặt đơn.

#### 2) `createOrder` — Tạo đơn hàng mới
- **Bước 1 — Xác thực & Validate:** Kiểm tra `req.user` ngay đầu hàm (trước khối `try/catch`, nếu chưa có trả `401`). Kiểm tra đủ 3 ID dịch vụ/rank và `accountInfo.inGameAccount`, `accountInfo.inGamePassword` (thiếu trả `400`).
- **Bước 2 — Tính lại giá ở Backend:** Luôn gọi lại `PriceCalculator.calculate(...)` ở server, **tuyệt đối không tin giá tiền gửi từ Frontend** để chống sửa request/gian lận giá.
- **Bước 3 — Sinh mã đơn & mã chuyển khoản:**
  - Dùng vòng `while` tối đa `10` lần gọi `VietQRService.generateOrderCode()` và kiểm tra `Order.exists({ orderCode })` (dùng `.exists()` thay vì `.findOne()` để tối ưu hiệu năng — chỉ kiểm tra tồn tại chứ không tải toàn bộ document).
  - Sinh `transferCode = VietQRService.generateTransferCode()`, ghép thành `transferMessage = "NAP " + transferCode`.
- **Bước 4 — Lưu DB & trả VietQR:**
  - Lưu `Order.create(...)` với `userId: req.user.id`, `customOptions: priceResult.appliedOptions || []`, trim các chuỗi đầu vào (trừ `inGamePassword` giữ nguyên), `paymentStatus: 'pending'`, `orderStatus: 'pending'`.
  - Tạo `qrUrl = VietQRService.generateVietQRUrl(transferMessage, newOrder.totalPrice)` và trả về HTTP `201` kèm thông tin ngân hàng `bankInfo`.

#### 3) `getMyOrders` — Lấy danh sách đơn của khách hàng hiện tại
- Kiểm tra `req.user` (`401`).
- Query `Order.find({ userId: req.user.id })`, `.populate(...)` tên/ảnh dịch vụ và bậc rank, sắp xếp mới nhất lên đầu `.sort({ createdAt: -1 })`.
- Dùng `.map()` chuyển mỗi document thành object thường (`order.toObject()`) rồi gắn thêm `transferCode` (fallback `order.orderCode.toLowerCase()`), `transferMessage`, `bankInfo`, `qrUrl`.

#### 4) `getOrderIdbyOrderCode` — Tra cứu nhanh `_id` từ mã đơn `orderCode`
- **Mục đích:** Khi người dùng hoặc hệ thống chỉ có mã đơn hàng (VD: `ORD12345`) và cần lấy MongoDB `_id` để điều hướng sang trang chi tiết `/orders/:id`.
- **Xử lý:** Chuẩn hóa `orderCode.toUpperCase()` (khớp với `uppercase: true` trong Schema) và dùng `.select('_id')` để chỉ lấy duy nhất trường `_id` cho nhẹ và không làm lộ thông tin đơn. Không tìm thấy trả `404`, tìm thấy trả `200` với `{ success: true, orderId: order._id }`.

#### 5) `getOrderById` — Xem chi tiết 1 đơn hàng
- Kiểm tra đăng nhập (`401`).
- Tìm theo `id` kèm populate `userId` (`name`, `email`, `phoneNumber`), `serviceId`, `startRankTierId`, `targetRankTierId`. Không thấy trả `404`.
- **Phân quyền (Authorization) (D266–D275):** Chỉ cho phép xem nếu `req.user.role === 'admin'` **hoặc** `orderUserId === req.user.id`. Nếu người dùng khác cố truy cập ID đơn của người khác -> trả `403 Forbidden`.
- Trả HTTP `200` kèm thông tin QR và ngân hàng.

#### 5) `getPaymentStatus` — Kiểm tra trạng thái thanh toán (QR Polling) (D302–D337)
- Endpoint **public** để màn hình VietQR trên Frontend gọi định kỳ (polling) kiểm tra xem đơn đã chuyển sang `paid` chưa.
- Linh hoạt nhận `id` là MongoDB `ObjectId` (kiểm tra bằng `mongoose.Types.ObjectId.isValid(id)`) hoặc mã `orderCode` (`id.toUpperCase()`).
- Chỉ `.select('paymentStatus orderStatus orderCode totalPrice')` — tức là **không trả thông tin nhạy cảm** như tài khoản/mật khẩu game vì đây là route public.

#### 6) `updateRefundInfo` — Khách gửi thông tin ngân hàng nhận hoàn tiền (D339–D406)
- Kiểm tra đăng nhập (`401`), kiểm tra đủ `bankName`, `accountNumber`, `accountHolder` (`400`).
- Tìm đơn (`404`), kiểm tra quyền sở hữu (`admin` hoặc chính chủ -> `403`).
- **Kiểm tra trạng thái nghiệp vụ (D381–D387):** Chỉ cho phép gửi thông tin hoàn tiền khi `order.orderStatus === 'canceled'`.
- Cập nhật `order.refundInfo` (giữ lại các trường cũ bằng `...order.refundInfo`, viết hoa `accountHolder.trim().toUpperCase()`), gọi `await order.save()`.

#### 7) `getAllOrders` — Admin lấy danh sách toàn bộ đơn có lọc & phân trang (D408–D470)
- Nhận query params: `status`, `paymentStatus`, `page` (mặc định `1`), `limit` (mặc định `10`).
- Dùng `Math.max(1, parseInt(...))` để tránh số trang/limit âm hoặc 0.
- Dùng `Promise.all([Order.countDocuments(query), Order.find(query)...skip(skip).limit(pageSize)])` để **đếm tổng số bản ghi và lấy dữ liệu song song**, tối ưu thời gian phản hồi.
- Trả về `total`, `page`, `totalPages: Math.ceil(total / pageSize)`, `orders: ordersWithQR`.

#### 8) `updateOrderStatus` — Admin cập nhật trạng thái đơn (D472–D529)
- Kiểm tra `orderStatus` phải nằm trong `['pending', 'in_progress', 'completed', 'canceled']`.
- Nếu có file ảnh upload qua Multer (`req.file`), gọi `CloudinaryService.uploadToCloudinary(req.file.buffer, 'proofs')` để lấy URL ảnh lưu vào `proofImage`.
- Logic chuyển trạng thái tự động:
  - Khi `orderStatus === 'completed'`: lưu `proofImage` (nếu có); nếu `paymentStatus === 'pending'` thì tự động chuyển thành `'paid'`.
  - Khi `orderStatus === 'canceled'` và có `cancelReason`: lưu `order.cancelReason = cancelReason.trim()`.

#### 9) `confirmRefund` — Admin xác nhận đã hoàn tiền cho khách (D531–D573)
- Tìm đơn (`404`). Nếu có `req.file`, upload ảnh bill hoàn tiền lên Cloudinary thư mục `'refunds'`.
- Đặt `order.paymentStatus = 'refunded'`, đảm bảo `order.orderStatus` là `'canceled'`.
- Cập nhật `order.refundInfo.refundProof` và gắn thời gian `refundedAt: new Date()`.

---

### 2.3. [`orderRoutes.ts`](file:///d:/LTW%20cần%20học/BE/orderRoutes.ts) — Định Tuyến API Đơn Hàng

```ts
router.post('/calculate', OrderController.calculateOrderPrice);                                  // Public
router.get('/:id/payment-status', OrderController.getPaymentStatus);                             // Public
router.post('/', AuthMiddleware.verifyToken, OrderController.createOrder);
router.get('/my-orders', AuthMiddleware.verifyToken, OrderController.getMyOrders);
router.get('/:id', AuthMiddleware.verifyToken, OrderController.getOrderById);
router.get('/order-code/:orderCode', AuthMiddleware.verifyToken, OrderController.getOrderIdbyOrderCode);
router.patch('/:id/refund-info', AuthMiddleware.verifyToken, OrderController.updateRefundInfo);
```

- **Điểm tinh tế cần nhớ:**
  - Route `GET /my-orders` được đặt **trước** `GET /:id`. Nếu đặt ngược lại, khi client gọi `/orders/my-orders`, Express sẽ khớp nhầm vào `/:id` với `id = "my-orders"`, dẫn tới lỗi CastError của MongoDB!
  - Route `GET /order-code/:orderCode` có 2 phân đoạn path (`/order-code/...`) nên không bị xung đột với `GET /:id` (chỉ có 1 phân đoạn).
- Các route cần đăng nhập đều đi qua middleware `AuthMiddleware.verifyToken` để giải mã JWT và gán `req.user`.

---

### 2.4. [`Review.ts`](file:///d:/LTW%20cần%20học/BE/Review.ts) — Mongoose Model cho Đánh Giá

- Gồm các trường: `userId` (`ref: 'User'`), `serviceId` (`ref: 'Service'`), `orderId` (`ref: 'Order'`, **`unique: true`**), `rating` (`Number`, `min: 1`, `max: 5`), `comment` (`String`, `trim: true`), kèm `{ timestamps: true }`.
- **Ý nghĩa `unique: true` trên `orderId`:** Đảm bảo ở tầng Database rằng **mỗi đơn hàng chỉ có tối đa 1 đánh giá** (quan hệ 1–1 giữa `Order` và `Review`).

---

### 2.5. [`reviewController.ts`](file:///d:/LTW%20cần%20học/BE/reviewController.ts) — Xử Lý Nghiệp Vụ Đánh Giá

1. **`getReviews` (D14–D40):**
   - Hỗ trợ lọc theo `?serviceId=...`.
   - Populate `userId` (chỉ lấy `name` để không lộ email/mật khẩu/SĐT người đánh giá) và `serviceId` (`name thumbnail`). Sắp xếp mới nhất trước.
2. **`createReview` (D42–D125):** Kiểm tra lần lượt 6 lớp bảo vệ:
   - Đã đăng nhập chưa (`req.user` -> `401`).
   - Đủ `orderId`, `serviceId`, `rating !== undefined`, `comment` chưa (`400`).
   - `rating` ép sang `Number` có hợp lệ trong khoảng `1..5` không (`400`).
   - Đơn hàng `orderId` có tồn tại không (`404`).
   - Đơn hàng đó có đúng là của `req.user.id` không (`403` — chống đánh giá hộ đơn người khác).
   - Đơn hàng đã hoàn thành chưa (`order.orderStatus === 'completed'` -> nếu chưa trả `400`).
   - Đơn hàng đã được đánh giá trước đó chưa (`Review.findOne({ orderId })` -> nếu rồi trả `400`).
   - Hợp lệ hết mới gọi `Review.create(...)` và trả HTTP `201`.
3. **`deleteReview` (D127–D151):**
   - Tìm và xóa theo `id` bằng `Review.findByIdAndDelete(id)`, không thấy trả `404`, thành công trả `200`.

---

### 2.6. [`reviewRoutes.ts`](file:///d:/LTW%20cần%20học/BE/reviewRoutes.ts) — Định Tuyến API Đánh Giá

- `GET /`: Public, ai cũng xem được đánh giá của dịch vụ.
- `POST /`: Có `AuthMiddleware.verifyToken`, chỉ user đã đăng nhập mới được gửi đánh giá.

---

## 3. Bộ Câu Hỏi Vấn Đáp Hay Gặp & Gợi Ý Trả Lời

1. **Tại sao khi tạo đơn (`createOrder`), Frontend đã gửi lên từ màn hình tính giá rồi mà Backend vẫn phải gọi `PriceCalculator.calculate` lại một lần nữa?**
   - *Trả lời:* Vì dữ liệu từ client (Frontend/Postman) hoàn toàn có thể bị người dùng dùng DevTools hoặc công cụ bắt request sửa đổi `totalPrice` thành 0đ hoặc 1.000đ. Backend là nguồn chân lý duy nhất (Single Source of Truth) nên bắt buộc phải lấy ID dịch vụ, rank đầu/cuối và `customOptions` để tự tính lại giá từ Database.

2. **Tại sao route `GET /my-orders` phải đặt trước `GET /:id` trong `orderRoutes.ts`?**
   - *Trả lời:* Express duyệt các route từ trên xuống dưới theo thứ tự khai báo. Nếu `/:id` đặt trước, chuỗi `"my-orders"` sẽ bị khớp vào tham số `:id` và truyền vào `Order.findById("my-orders")`, gây lỗi tìm kiếm ObjectId.

3. **Làm sao ngăn một user xem đơn hàng hoặc đánh giá đơn hàng của người khác (chống lỗi IDOR)?**
   - *Trả lời:* Sau khi tìm bản ghi `Order` theo `id`, controller luôn so sánh `extractIdString(order.userId)` với `req.user.id` lấy từ JWT token đã xác thực. Trong `getOrderById` và `updateRefundInfo`, chỉ cho phép nếu là chủ đơn hoặc `req.user.role === 'admin'`; còn trong `createReview`, chỉ chính chủ đơn hàng mới được đánh giá, nếu sai trả mã `403 Forbidden`.

4. **Làm thế nào hệ thống đảm bảo mỗi đơn hàng chỉ được đánh giá 1 lần?**
   - *Trả lời:* Kết hợp kiểm tra ở cả 2 tầng: tầng ứng dụng trong `createReview` kiểm tra `Review.findOne({ orderId })` trước khi tạo, và tầng Database trong `Review.ts` đặt `unique: true` cho trường `orderId` để chống trùng ngay cả khi 2 request gửi đồng thời (race condition).

5. **Tại sao endpoint `GET /:id/payment-status` lại là public (không có `verifyToken`)? Có lộ thông tin nhạy cảm không?**
   - *Trả lời:* Endpoint này phục vụ cơ chế polling tự động kiểm tra trạng thái thanh toán VietQR. Nó chỉ dùng `.select('paymentStatus orderStatus orderCode totalPrice')`, không trả về `accountInfo` (tài khoản/mật khẩu game) hay thông tin cá nhân khách hàng. Ngoài ra hàm này hỗ trợ tìm bằng cả `_id` lẫn `orderCode`.

6. **Trong `getAllOrders`, tại sao dùng `Promise.all`?**
   - *Trả lời:* Để chạy song song 2 truy vấn độc lập là `Order.countDocuments(query)` (đếm tổng số đơn để tính `totalPages`) và `Order.find(query)...` (lấy danh sách đơn của trang hiện tại), giảm tổng thời gian chờ DB xuống bằng thời gian của câu truy vấn chậm hơn thay vì cộng dồn cả hai.

7. **Cách xử lý upload ảnh bằng chứng (`proofImage`, `refundProof`) hoạt động như thế nào?**
   - *Trả lời:* Khi Admin gửi request `multipart/form-data` có đính kèm file ảnh (được middleware như Multer đọc vào `req.file.buffer`), controller gọi `CloudinaryService.uploadToCloudinary(req.file.buffer, ...)` để đẩy ảnh lên Cloudinary (thư mục `'proofs'` hoặc `'refunds'`) và chỉ lưu đường dẫn URL trả về vào MongoDB. Nếu không upload file mới mà truyền URL chuỗi trong `req.body`, hệ thống vẫn hỗ trợ giữ URL đó.

8. *(Câu hỏi mở rộng nếu thầy cô hỏi về bảo mật)* **Trường `inGamePassword` trong `Order.ts` hiện đang lưu thế nào?**
   - *Trả lời trung thực theo code:* Hiện tại trong `Order.ts` và `orderController.ts`, `inGamePassword` đang được lưu dạng chuỗi gốc (plaintext) để Admin/Booster có thể xem được mật khẩu game và đăng nhập cày hộ cho khách (hiển thị ở `ManageOrders.tsx`). Nếu phát triển thêm cho sản phẩm thực tế, có thể nâng cấp bằng cách mã hóa đối xứng (như AES-256) trước khi lưu vào DB và chỉ giải mã khi trả về cho Admin/Booster có quyền.
