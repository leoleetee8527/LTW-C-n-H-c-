# Tài Liệu Ôn Tập Vấn Đáp Cuối Kì — Phần Frontend (`FE/`)

> Tài liệu này giải thích chi tiết cấu trúc, luồng dữ liệu, các kỹ thuật React/TypeScript/Zustand và câu hỏi vấn đáp cho 7 file trong thư mục `FE/` (giao diện khách hàng & quản trị viên bằng **React + TypeScript + Zustand + React Router + Axios + Tailwind CSS + Lucide Icons**).

---

## 1. Tổng Quan Kiến Trúc & Danh Sách File

Các file trong `FE/` chia làm 3 nhóm: **State Management (Store)**, **Trang dành cho Khách hàng (Client Pages)** và **Trang dành cho Quản trị viên (Admin Pages)**:

| Nhóm | File | Vai trò chính |
| :--- | :--- | :--- |
| **Store** | [`useBookingStore.ts`](file:///d:/LTW%20cần%20học/FE/useBookingStore.ts) | Lưu trữ cấu hình đặt đơn cày rank toàn cục (Zustand + `persist` vào `localStorage`) và gọi API tính giá |
| **Client** | [`CheckoutPage.tsx`](file:///d:/LTW%20cần%20học/FE/CheckoutPage.tsx) | Trang nhập thông tin tài khoản game, chọn phương thức thanh toán, tạo đơn và hiển thị thẻ VietQR |
| **Client** | [`MyOrdersPage.tsx`](file:///d:/LTW%20cần%20học/FE/MyOrdersPage.tsx) | Trang danh sách đơn hàng của tôi, có bộ lọc tab theo trạng thái đơn |
| **Client** | [`OrderDetailPage.tsx`](file:///d:/LTW%20cần%20học/FE/OrderDetailPage.tsx) | Trang chi tiết đơn hàng: xem lại QR, ẩn/hiện mật khẩu game, gửi STK hoàn tiền (nếu hủy), gửi đánh giá (nếu xong) |
| **Admin** | [`AdminDashboard.tsx`](file:///d:/LTW%20cần%20học/FE/AdminDashboard.tsx) | Trang tổng quan thống kê doanh thu, số đơn theo trạng thái, link truy cập nhanh và 8 đơn mới nhất |
| **Admin** | [`ManageOrders.tsx`](file:///d:/LTW%20cần%20học/FE/ManageOrders.tsx) | Trang quản lý đơn hàng: lọc theo trạng thái, phân trang, modal cập nhật tiến độ + upload ảnh proof, modal xác nhận hoàn tiền |
| **Admin** | [`ManageReviews.tsx`](file:///d:/LTW%20cần%20học/FE/ManageReviews.tsx) | Trang quản lý bình luận/đánh giá của khách hàng và xóa bình luận |

### Sơ đồ luồng đi của người dùng (Client & Admin Flow)

```mermaid
flowchart LR
    A[Trang chọn Game / Rank] -->|Lưu state vào Zustand| B[useBookingStore\ncalculatePricePreview]
    B -->|POST /orders/calculate| C[CheckoutPage\nNhập acc + pass game]
    C -->|POST /orders| D[Hiển thị VietQRPaymentCard]
    D -->|onComplete / resetBooking| E[OrderDetailPage\n/orders/:id]
    E -->|Nếu pending| F[Mở VietQRModal thanh toán]
    E -->|Nếu completed| G[Xem proofImage & POST /reviews]
    E -->|Nếu canceled| H[Gửi STK PATCH /orders/:id/refund-info]
    I[Admin: ManageOrders] -->|PATCH /admin/orders/:id/status| E
    I -->|PATCH /admin/orders/:id/confirm-refund| E
```

---

## 2. Giải Thích Chi Tiết Từng File

### 2.1. [`useBookingStore.ts`](file:///d:/LTW%20cần%20học/FE/useBookingStore.ts) — Quản Lý State Đặt Đơn Bằng Zustand

File sử dụng thư viện **Zustand** kết hợp middleware `persist` để đồng bộ state cấu hình đặt đơn vào `localStorage` dưới key `'booking-storage'`.

#### State được lưu trữ:
- `selectedGame`, `selectedService`, `startRankTier`, `targetRankTier`: đối tượng game, dịch vụ và 2 mốc rank đang chọn.
- `customOptionsSelection`: `Record<string, { selected: boolean; inputValue: string }>` — lưu các tùy chọn phụ thêm (checkbox + ô nhập nếu có).
- `pricePreview`, `isCalculating`, `calculationError`: kết quả báo giá trả về từ Backend, trạng thái loading và thông báo lỗi.

#### Logic nổi bật trong các Actions:
1. **`setSelectedGame` (D48–D58):** Khi đổi game mới, reset toàn bộ `selectedService`, `startRankTier`, `targetRankTier`, `customOptionsSelection`, `pricePreview` về rỗng để tránh giữ lại rank của game cũ.
2. **`setStartRankTier` & `setTargetRankTier` (D69–D94):**
   - Kiểm tra điều kiện logic `targetRankTier.index <= startRankTier.index` (rank đích phải cao hơn rank hiện tại).
   - Nếu chọn `startRankTier` mới cao hơn hoặc bằng `targetRankTier` đang có -> xóa `targetRankTier`, gán `calculationError` và không gọi API.
   - Khi hợp lệ -> tự động gọi `get().calculatePricePreview()`.
3. **`toggleCustomOption` & `setCustomOptionInput` (D96–D126):**
   - `toggleCustomOption` bật/tắt tùy chọn theo `key` rồi gọi ngay `calculatePricePreview()` để cập nhật lại giá.
   - `setCustomOptionInput` tự động đánh dấu `selected: true` khi người dùng gõ vào ô input của tùy chọn đó.
4. **`calculatePricePreview` (D128–D179):**
   - Chuyển `customOptionsSelection` từ dạng object/map sang mảng `[{ key, inputValue }]` chỉ gồm các mục `val.selected === true`.
   - Gọi `POST /orders/calculate` qua `axiosClient`, lưu kết quả vào `pricePreview` hoặc bắt lỗi lưu vào `calculationError`.
5. **`resetBooking` (D181–D192):** Xóa sạch cấu hình sau khi khách đã tạo đơn xong.

---

### 2.2. [`CheckoutPage.tsx`](file:///d:/LTW%20cần%20học/FE/CheckoutPage.tsx) — Trang Thanh Toán & Tạo Đơn

Component hiển thị theo **3 trạng thái (3 nhánh `return`)**:

1. **Nhánh 1 — Đã tạo đơn thành công (`if (createdOrderData)` ở D56–D95):**
   - Render component `VietQRPaymentCard` với `orderCode`, `transferCode`, `transferMessage`, `totalPrice`, `qrUrl`, `bankInfo`, `orderId`.
   - Khi thanh toán hoàn tất (`onComplete`), gọi `resetBooking()` để dọn store rồi `navigate('/orders/' + targetId)` chuyển sang trang chi tiết đơn.
2. **Nhánh 2 — Chưa chọn đủ cấu hình (`if (!selectedGame || ... || !pricePreview)` ở D102–D121):**
   - Chặn người dùng truy cập thẳng URL `/checkout` khi chưa chọn game/rank/giá, hiện thông báo và nút quay về trang chủ `/`.
3. **Nhánh 3 — Form điền thông tin & Tóm tắt đơn (D170–D395):**
   - **Cột trái (`lg:col-span-7`):** Form nhập `inGameAccount`, `inGamePassword`, `inGameName` (IGN), `inGameServer` (mặc định `'VN'`), `note` và chọn `paymentMethod` (`'VIETQR'` hoặc `'MOCK_CARD'`).
   - **Xử lý submit (`handleSubmit` ở D124–D168):**
     - Validate tài khoản và mật khẩu không được để trống sau `.trim()`.
     - Gom `customOptionsSelection` đang được chọn thành mảng, gửi `POST /orders`.
     - Thành công -> lưu `res.data.order` vào `createdOrderData` để chuyển ngay sang màn hình quét mã QR (Nhánh 1).
   - **Cột phải (`lg:col-span-5`):** Hiển thị bản tóm tắt lấy từ `useBookingStore`: tên game, tên dịch vụ, chặng rank (`startRankTier.name → targetRankTier.name`), `appliedOptions`, `basePrice`, `multiplier` và `totalPrice` định dạng tiền Việt bằng `.toLocaleString('vi-VN')`.

---

### 2.3. [`MyOrdersPage.tsx`](file:///d:/LTW%20cần%20học/FE/MyOrdersPage.tsx) — Danh Sách Đơn Hàng Của Tôi

1. **Tải dữ liệu an toàn với `AbortController` (D22–D43):**
   - Gọi `GET /orders/my-orders` trong `useEffect` phụ thuộc `[refreshToken]`.
   - Truyền `{ signal: controller.signal }` và cleanup `return () => controller.abort()` để hủy request nếu component bị unmount trước khi API trả về (tránh memory leak và cảnh báo React).
   - Nút "Làm mới" tăng `refreshToken` lên 1 để kích hoạt `useEffect` tải lại.
2. **Lọc phía Client (D50–D52 & D131–D152):**
   - Dùng tab `selectedStatus` (`'all' | 'pending' | 'in_progress' | 'completed' | 'canceled'`) để `orders.filter(...)` trực tiếp trên mảng `orders` đã tải về (không cần gọi lại API mỗi lần đổi tab).
3. **Hiển thị Badge trạng thái & Type Narrowing (D54–D106, D183–D194):**
   - Hai hàm `getOrderStatusBadge` và `getPaymentStatusBadge` ánh xạ trạng thái sang màu sắc tương ứng (ví dụ `in_progress` có icon quay `animate-spin`).
   - Vì Mongoose có thể trả về `serviceId`, `startRankTierId`, `targetRankTierId` dưới dạng `string` (chưa populate) hoặc `object` (đã populate), code dùng kiểm tra `typeof order.serviceId === 'object' && order.serviceId && 'name' in order.serviceId` (TypeScript type guard) để tránh lỗi runtime.

---

### 2.4. [`OrderDetailPage.tsx`](file:///d:/LTW%20cần%20học/FE/OrderDetailPage.tsx) — Chi Tiết Đơn Hàng (Đa Chức Năng)

Đây là trang trung tâm của khách hàng sau khi đặt đơn, lấy `:id` từ URL qua `useParams<{ id: string }>()`.

1. **Tải chi tiết đơn & đồng bộ state `loadedOrderId` (D54–D87, D158):**
   - Gọi `GET /orders/${id}` với `AbortController`.
   - Nếu đơn đã có sẵn `refundInfo.accountNumber`, tự động điền sẵn vào `refundForm`.
   - Điều kiện loading `if (loading || loadedOrderId !== id)` đảm bảo khi chuyển từ đơn A sang đơn B (cùng component, đổi `:id`), giao diện luôn hiện spinner thay vì chớp nháy dữ liệu cũ của đơn A.
2. **Xem mã QR & Ẩn/Hiện mật khẩu (D234–D242, D316–D333, D595–D611):**
   - Nếu `order.paymentStatus === 'pending' && order.qrUrl`, hiện nút mở `VietQRModal`. Khi thanh toán xong (`onComplete`), đóng modal và tăng `refreshToken` để tải lại trạng thái mới nhất.
   - Mật khẩu game mặc định che bằng `'••••••••••••'`, bấm icon mắt (`showPassword`) để toggle ẩn/hiện.
3. **Render động theo trạng thái đơn (`order.orderStatus`) ở cột phải (D358–D591):**
   - **Trường hợp 1 — `completed` (D360–D457):**
     - Hiển thị `order.proofImage` (bấm vào mở tab mới xem ảnh lớn).
     - Hiển thị **Form đánh giá sao (1–5 sao) + bình luận**: `handleReviewSubmit` lấy `serviceId` (xử lý cả trường hợp object hoặc string) và gửi `POST /reviews` kèm `orderId`, `serviceId`, `rating`, `comment`. Gửi xong set `hasReviewed = true` để ẩn form.
   - **Trường hợp 2 — `canceled` (D460–D575):**
     - Hiển thị `order.cancelReason` từ Admin.
     - Nếu `order.paymentStatus === 'refunded'`: hiển thị thông báo đã hoàn tiền, thời gian `refundedAt` và ảnh bill `refundProof`.
     - Nếu chưa hoàn tiền: hiển thị form nhập `bankName`, `accountNumber`, `accountHolder`, gửi `PATCH /orders/${id}/refund-info` (`handleRefundSubmit`) và cập nhật lại `order` từ response.
   - **Trường hợp 3 — `pending` hoặc `in_progress` (D578–D590):**
     - Hiển thị hộp hướng dẫn cho khách (không tự đăng nhập nick khi đang cày, chú ý OTP 2 lớp...).

---

### 2.5. [`AdminDashboard.tsx`](file:///d:/LTW%20cần%20học/FE/AdminDashboard.tsx) — Trang Tổng Quan Admin

1. **Gọi song song 3 API bằng `Promise.all` (D28–D38):**
   - Tải cùng lúc `/admin/orders?limit=100`, `/games?all=true` và `/services` kèm `AbortController`.
2. **Tính toán các chỉ số thống kê (Derived State) (D55–D61):**
   - `totalRevenue`: lọc các đơn có `paymentStatus === 'paid' || orderStatus === 'completed'` rồi dùng `.reduce()` cộng `totalPrice`.
   - Đếm `pendingCount`, `inProgressCount`, `completedCount`, tính tỉ lệ hoàn thành `%`.
3. **Giao diện (D87–D300):**
   - 4 thẻ Metrics (Doanh thu, Chờ xử lý, Đang cày, Hoàn thành).
   - 3 thẻ điều hướng nhanh sang `/admin/games`, `/admin/services`, `/admin/orders`.
   - Bảng hiển thị 8 đơn hàng mới nhất (`orders.slice(0, 8)`).

---

### 2.6. [`ManageOrders.tsx`](file:///d:/LTW%20cần%20học/FE/ManageOrders.tsx) — Trang Quản Lý Đơn Hàng (Admin)

1. **Lọc & Phân trang phía Server (Server-side Pagination & Filtering) (D39–D67):**
   - Khác với `MyOrdersPage` lọc ở client, `ManageOrders` gửi `?page=${page}&limit=10` và `&status=${statusFilter}` lên `GET /admin/orders`.
   - Khi đổi `statusFilter`, đặt lại `setPage(1)` để tránh kẹt ở trang lớn hơn tổng số trang mới.
   - Nhận về `orders` và `totalPages` để render thanh phân trang "Trước / Sau".
2. **Bảng dữ liệu chi tiết cho Admin/Booster (D217–D366):**
   - Hiển thị đầy đủ: `orderCode`, `transferCode`, tên + SĐT khách, dịch vụ + chặng rank + `customOptions` có `inputValue`, tài khoản game + server + note, **mật khẩu game**, tổng tiền, trạng thái thanh toán & trạng thái đơn.
   - Nút **"Hoàn tiền"** chỉ xuất hiện khi `o.orderStatus === 'canceled'` và chỉ bật khi khách đã gửi STK (`hasRefundInfo`) và chưa hoàn (`o.paymentStatus !== 'refunded'`).
3. **2 Modal nghiệp vụ sử dụng `FormData` upload ảnh:**
   - **Modal 1 — Cập nhật tiến độ (`handleUpdateStatusSubmit`, D93–D128):**
     - Cho phép chọn trạng thái mới (`pending`, `in_progress`, `completed`, `canceled`).
     - Nếu `completed`: cho phép chọn file ảnh (`proofImageFile`) hoặc dán URL (`proofImageUrl`).
     - Nếu `canceled`: bắt buộc nhập `cancelReason`.
     - Đóng gói vào `new FormData()`, gửi `PATCH /admin/orders/${selectedOrder._id}/status` với header `'Content-Type': 'multipart/form-data'`.
   - **Modal 2 — Xác nhận hoàn tiền (`handleConfirmRefundSubmit`, D131–D159):**
     - Hiển thị thông tin ngân hàng khách cung cấp (`bankName`, `accountNumber`, `accountHolder`) và số tiền hoàn.
     - Cho phép tải ảnh bill chuyển khoản (`refundProofFile`) hoặc dán URL, đóng gói `FormData` gửi `PATCH /admin/orders/${selectedOrder._id}/confirm-refund`.

---

### 2.7. [`ManageReviews.tsx`](file:///d:/LTW%20cần%20học/FE/ManageReviews.tsx) — Trang Quản Lý Bình Luận (Admin)

1. **Tải và hiển thị đánh giá (D40–D68, D143–D211):**
   - Gọi `GET /reviews`, hiển thị danh sách thẻ `<article>` gồm tên khách (`getCustomerName`), tên dịch vụ (`getServiceName`), số sao render bằng vòng lặp 5 ngôi sao `Array.from({ length: 5 })`, nội dung `comment` (giữ xuống dòng bằng `whitespace-pre-wrap`), và ngày giờ định dạng theo locale `'vi-VN'`.
2. **Xóa bình luận với Optimistic/Local State Update (D75–D88):**
   - Hỏi xác nhận bằng `window.confirm(...)`.
   - Gọi `DELETE /admin/reviews/${review._id}`, đặt `deletingReviewId` để hiện spinner riêng trên nút Xóa của đúng bình luận đó (tránh bấm đúp).
   - Sau khi API thành công, cập nhật danh sách trực tiếp trên state bằng `setReviews((curr) => curr.filter((item) => item._id !== review._id))` mà không cần gọi lại API GET toàn bộ danh sách.
3. **Helper xử lý lỗi chuẩn Axios (D28–D31):**
   - Dùng `axios.isAxiosError<{ message?: string }>(error)` để trích xuất thông báo lỗi từ Backend an toàn với TypeScript.

---

## 3. Bộ Câu Hỏi Vấn Đáp Hay Gặp & Gợi Ý Trả Lời

1. **Tại sao trong `useBookingStore.ts` lại dùng Zustand kèm middleware `persist`?**
   - *Trả lời:* Để lưu cấu hình game, dịch vụ, bậc rank và các tùy chọn khách đang chọn vào `localStorage` (`'booking-storage'`). Nhờ vậy khi người dùng chuyển từ trang tính giá sang `/checkout` hoặc lỡ nhấn F5 tải lại trang, dữ liệu đã chọn không bị mất. Sau khi tạo đơn thành công mới gọi `resetBooking()`.

2. **Tại sao các `useEffect` gọi API (`MyOrdersPage`, `OrderDetailPage`, `AdminDashboard`, `ManageOrders`, `ManageReviews`) đều dùng `AbortController`?**
   - *Trả lời:* Để hủy các HTTP request đang chạy dở khi component unmount (ví dụ user chuyển trang nhanh) hoặc khi dependency (`id`, `page`, `statusFilter`, `refreshToken`) thay đổi trước khi request cũ kịp trả về. Điều này tránh được tình trạng **race condition** (dữ liệu của request cũ ghi đè lên request mới) và tránh cập nhật state trên component đã unmount.

3. **Sự khác nhau giữa cách lọc đơn hàng ở `MyOrdersPage` và `ManageOrders` là gì? Tại sao làm vậy?**
   - *Trả lời:* `MyOrdersPage` lọc phía **Client** (`orders.filter(...)`) vì số lượng đơn của một khách hàng thường ít, tải 1 lần giúp chuyển tab tức thì không tốn thêm request. Ngược lại, `ManageOrders` của Admin có thể có hàng trăm/nghìn đơn từ mọi user nên dùng lọc và phân trang phía **Server** (`?page=...&limit=10&status=...`) để giảm tải bộ nhớ và băng thông.

4. **Tại sao trong `ManageOrders.tsx` khi gọi API cập nhật trạng thái và hoàn tiền lại dùng `FormData` thay vì gửi JSON thông thường?**
   - *Trả lời:* Vì hai thao tác này hỗ trợ Admin tải trực tiếp file ảnh từ máy tính (`<input type="file" />`, biến `File` nằm trong `proofImageFile` / `refundProofFile`). Dữ liệu chứa binary file bắt buộc phải gửi dưới dạng `multipart/form-data` thông qua `FormData` để middleware Multer ở Backend đọc được `req.file`.

5. **Trong `OrderDetailPage.tsx`, dòng `if (loading || loadedOrderId !== id)` có tác dụng gì?**
   - *Trả lời:* Khi người dùng đang xem chi tiết đơn A (`/orders/111`) và điều hướng sang đơn B (`/orders/222`), React tái sử dụng cùng component `OrderDetailPage` nên state `order` vẫn đang giữ dữ liệu của đơn A trong vài mili-giây trước khi `useEffect` chạy xong. So sánh `loadedOrderId !== id` giúp hiển thị trạng thái loading ngay lập tức, tránh chớp nháy dữ liệu cũ.

6. **Trong các file FE, tại sao hay có đoạn `typeof order.serviceId === 'object' && 'name' in order.serviceId`?**
   - *Trả lời:* Trong TypeScript (`types`), các trường khóa ngoại như `serviceId`, `userId`, `startRankTierId` thường được khai báo kiểu union là `string | IService` (vì API có lúc trả ObjectId string chưa populate, có lúc trả object đã populate). Việc kiểm tra `typeof === 'object'` và `'name' in ...` là kỹ thuật **Type Narrowing** để TypeScript cho phép truy cập `.name` an toàn mà không bị lỗi runtime nếu dữ liệu chưa populate.

7. **Cách `ManageReviews.tsx` cập nhật giao diện sau khi xóa bình luận khác gì với `ManageOrders.tsx` sau khi cập nhật đơn?**
   - *Trả lời:* `ManageReviews` lọc bỏ phần tử vừa xóa ngay trên state local (`reviews.filter(item => item._id !== review._id)`), giúp tiết kiệm 1 lần gọi lại API. Còn `ManageOrders` gọi `refreshOrders()` (tăng `refreshToken`) để fetch lại từ server vì server có thể tự thay đổi thêm các trường khác (ví dụ khi đổi `completed` thì server tự đổi `paymentStatus` thành `paid`, hoặc gắn `refundedAt`).

8. **Tại sao `AdminDashboard.tsx` dùng `Promise.all` thay vì `await` từng API một?**
   - *Trả lời:* 3 API `/admin/orders`, `/games`, `/services` hoàn toàn độc lập nhau. Dùng `Promise.all` giúp gửi cả 3 request cùng lúc (song song), giảm tổng thời gian tải trang Dashboard thay vì phải chờ cái này xong mới gọi cái tiếp theo.
