// 404 cho đường dẫn không tồn tại
export function notFound(req, res) {
  res.status(404).json({ error: `Không tìm thấy ${req.method} ${req.originalUrl}` });
}

// Bộ xử lý lỗi chung (Express 5 tự chuyển lỗi của hàm async vào đây)
export function errorHandler(err, req, res, next) {
  let status = err.status || 500;
  let message = err.message;

  if (err.name === "MulterError") {
    status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    message = err.code === "LIMIT_FILE_SIZE" ? "Ảnh quá lớn (tối đa 5MB)" : `Upload không hợp lệ: ${err.message}`;
  } else if (err.name === "ValidationError") {
    status = 400;
    message = Object.values(err.errors).map((e) => e.message).join("; ");
  } else if (err.name === "CastError") {
    status = 400;
    message = `Giá trị '${err.path}' không hợp lệ`;
  } else if (err.code === 11000) {
    status = 409;
    message = `Đã tồn tại: ${Object.keys(err.keyValue || {}).join(", ")}`;
  }

  // Lỗi 5xx có chủ đích (vd 503 chưa cấu hình, 429) chỉ in một dòng; lỗi bất ngờ mới in cả stack
  if (status >= 500) err.status ? console.error(`[${status}] ${err.message}`) : console.error(err);
  res.status(status).json({ error: status >= 500 ? "Lỗi máy chủ" : message, ...(status < 500 && err.details ? { details: err.details } : {}) });
}
