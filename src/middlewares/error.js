// 404 cho đường dẫn không tồn tại
export function notFound(req, res) {
  res.status(404).json({ error: `Không tìm thấy ${req.method} ${req.originalUrl}` });
}

// Bộ xử lý lỗi chung (Express 5 tự chuyển lỗi của hàm async vào đây)
export function errorHandler(err, req, res, next) {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? "Lỗi máy chủ" : err.message });
}
