import mongoose from "mongoose";
import { env } from "./env.js";
import DataUpstream from "../models/DataUpstream.js";
import ControlUpstream from "../models/ControlUpstream.js";

export async function connectDB() {
  await mongoose.connect(env.mongoUri, { dbName: env.dbName });
  console.log(`MongoDB đã kết nối (database: ${env.dbName})`);
  // Tạo collection time-series (và index) nếu chưa có
  await Promise.all([DataUpstream.init(), ControlUpstream.init()]);
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
