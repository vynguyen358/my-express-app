import { env } from "./config/env.js";
import { connectDB, disconnectDB } from "./config/db.js";
import app from "./app.js";

async function main() {
  await connectDB();
  const server = app.listen(env.port, () => {
    console.log(`Server chạy tại http://localhost:${env.port}  (${env.nodeEnv})`);
  });

  // Tắt gọn khi nhấn Ctrl+C
  const shutdown = async () => {
    console.log("Đang tắt server...");
    server.close();
    await disconnectDB();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Không khởi động được server:", err.message);
  process.exit(1);
});
