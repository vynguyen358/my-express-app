import { HttpError } from "../utils/httpError.js";

// validate({ username: { required: true, min: 3 } }) kiểm tra các trường chuỗi trong req.body
export const validate = (rules) => (req, res, next) => {
  const body = req.body || {};
  for (const [field, r] of Object.entries(rules)) {
    const v = body[field];
    if (v === undefined || v === null || v === "") {
      if (r.required) throw new HttpError(400, `Thiếu trường '${field}'`);
      continue;
    }
    if (typeof v !== "string") throw new HttpError(400, `'${field}' phải là chuỗi`);
    if (r.min && v.length < r.min) throw new HttpError(400, `'${field}' tối thiểu ${r.min} ký tự`);
    if (r.enum && !r.enum.includes(v))
      throw new HttpError(400, `'${field}' phải là một trong: ${r.enum.join(", ")}`);
  }
  next();
};
