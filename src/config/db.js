import mongoose from "mongoose";
import { env } from "./env.js";

export async function connectDB() {
  await mongoose.connect(env.mongoUri, { dbName: env.dbName });
  console.log(`MongoDB đã kết nối (database: ${env.dbName})`);
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
