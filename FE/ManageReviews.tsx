import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Loader2, MessageSquareText, RefreshCw, Star, Trash2, UserRound } from 'lucide-react';
import axiosClient from '../../api/axiosClient';
import type { IReview } from '../../types';

interface ReviewsResponse {
  success: boolean;
  reviews: IReview[];
}

// Các hàm helper lấy tên khách hàng, tên dịch vụ (type narrowing tránh lỗi nếu chưa populate)
const getCustomerName = (userId: IReview['userId']) =>
  typeof userId === 'object' && userId && 'name' in userId ? userId.name : 'Khách hàng';

const getServiceName = (serviceId: IReview['serviceId']) =>
  typeof serviceId === 'object' && serviceId && 'name' in serviceId
    ? serviceId.name
    : 'Dịch vụ không còn tồn tại';

const formatReviewDate = (date?: string) =>
  date
    ? new Date(date).toLocaleString('vi-VN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'Không rõ thời gian';

// Helper trích xuất message lỗi từ AxiosError một cách an toàn với TypeScript
const getErrorMessage = (error: unknown, fallback: string) =>
  axios.isAxiosError<{ message?: string }>(error)
    ? error.response?.data?.message || fallback
    : fallback;

const ManageReviews: React.FC = () => {
  const [reviews, setReviews] = useState<IReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshToken, setRefreshToken] = useState(0);
  // Lưu ID của bình luận đang xóa để hiện spinner đúng nút đó và khóa thao tác bấm đúp
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    // Tải toàn bộ danh sách đánh giá từ Backend
    const loadReviews = async () => {
      try {
        const response = await axiosClient.get<ReviewsResponse>('/reviews', {
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;
        if (!response.data.success) {
          setError('Không thể tải danh sách bình luận.');
          return;
        }

        setReviews(response.data.reviews || []);
        setError(null);
      } catch (requestError: unknown) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(requestError, 'Không thể tải danh sách bình luận.'));
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    void loadReviews();
    return () => controller.abort();
  }, [refreshToken]);

  const refreshReviews = () => {
    setLoading(true);
    setRefreshToken((token) => token + 1);
  };

  // Xóa bình luận và cập nhật trực tiếp mảng state ở Client (không cần gọi lại API GET)
  const handleDeleteReview = async (review: IReview) => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa bình luận này?')) return;

    try {
      setDeletingReviewId(review._id);
      setError(null);
      await axiosClient.delete(`/admin/reviews/${review._id}`);
      setReviews((currentReviews) => currentReviews.filter((item) => item._id !== review._id));
    } catch (deleteError: unknown) {
      setError(getErrorMessage(deleteError, 'Không thể xóa bình luận. Vui lòng thử lại.'));
    } finally {
      setDeletingReviewId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-black text-white">
            <MessageSquareText className="h-5 w-5 text-cyan-400" />
            Quản Lý Bình Luận
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Xem đánh giá của khách hàng theo từng dịch vụ và quản lý nội dung bình luận.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="rounded-full border border-cyan-500/20 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-300">
            {reviews.length} bình luận
          </span>
          <button
            type="button"
            onClick={refreshReviews}
            disabled={loading}
            className="rounded-xl border border-gaming-border bg-gaming-card p-2 text-slate-400 transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Làm mới danh sách bình luận"
            title="Làm mới"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-4 text-xs text-rose-400"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-gaming-border bg-gaming-card p-12 text-xs text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Đang tải danh sách bình luận…
        </div>
      ) : reviews.length === 0 ? (
        <div className="rounded-2xl border border-gaming-border bg-gaming-card p-12 text-center">
          <MessageSquareText className="mx-auto mb-3 h-8 w-8 text-slate-600" />
          <p className="text-sm font-semibold text-slate-300">Chưa có bình luận nào</p>
          <p className="mt-1 text-xs text-slate-500">
            Bình luận của khách hàng sẽ hiển thị tại đây.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {reviews.map((review) => {
            const customerName = getCustomerName(review.userId);

            return (
              <article
                key={review._id}
                className="rounded-2xl border border-gaming-border bg-gaming-card p-4 sm:p-5"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cyan-500/10 text-cyan-300">
                          <UserRound className="h-4 w-4" />
                        </span>
                        <span className="break-words text-sm font-bold text-white">
                          {customerName}
                        </span>
                      </div>
                      <span className="text-xs text-slate-500">
                        {getServiceName(review.serviceId)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1" aria-label={`${review.rating} trên 5 sao`}>
                      {Array.from({ length: 5 }, (_, index) => (
                        <Star
                          key={index}
                          className={`h-3.5 w-3.5 ${
                            index < review.rating
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-slate-700'
                          }`}
                        />
                      ))}
                      <span className="ml-1 text-xs font-semibold text-amber-300">
                        {review.rating}/5
                      </span>
                    </div>

                    <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-200">
                      {review.comment}
                    </p>

                    <p className="text-[11px] text-slate-500">
                      {formatReviewDate(review.createdAt)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleDeleteReview(review)}
                    disabled={deletingReviewId === review._id}
                    className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-400 transition-colors hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                    aria-label={`Xóa bình luận của ${customerName}`}
                  >
                    {deletingReviewId === review._id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    Xóa
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ManageReviews;
