import React from 'react';
import { RefreshCw, Home } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Đã xảy ra lỗi hiển thị không mong muốn.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[Ngôi Nhà Số ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[360px] w-full flex flex-col items-center justify-center p-6 bg-[#FAF8F5] text-center space-y-4 rounded-2xl border border-amber-200">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center text-2xl font-extrabold">
            !
          </div>
          <div className="space-y-1 max-w-md">
            <h2 className="text-base sm:text-lg font-extrabold text-stone-900">
              {this.props.fallbackTitle || 'Không gian 3D vừa gặp sự cố tạm thời'}
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
              Trình duyệt có thể vừa giải phóng bộ nhớ đồ họa WebGL khi chuyển qua nhiều mẫu nhà liên tiếp. Dữ liệu thiết kế của bạn vẫn được giữ an toàn.
            </p>
            {this.state.errorMessage && (
              <p className="text-[11px] font-mono text-stone-400 break-all pt-1">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
              Thử tải lại khung hình
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = '/';
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              Về trang chủ
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
