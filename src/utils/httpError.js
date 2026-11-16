export class HttpError extends Error {
  // details: thông tin thêm cho client, vd { fields: { min: "Phải là số" } }
  constructor(status, message, details) {
    super(message);
    this.status = status;
    if (details) this.details = details;
  }
}
