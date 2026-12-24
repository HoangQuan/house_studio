import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary fallbackTitle="Ngôi Nhà Số vừa gặp lỗi hiển thị tạm thời">
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
