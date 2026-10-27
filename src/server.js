import { env } from "./config/env.js";
import { connectDB, disconnectDB } from "./config/db.js";
import app from "./app.js";
import { startMqtt, stopMqtt } from "./services/mqttService.js";
import { stopDownstream } from "./services/downstreamService.js";
import { startScheduler, stopScheduler } from "./services/automationService.js";

async function main() {
  await connectDB();
  const server = app.listen(env.port, () => {
    console.log(`Server chạy tại http://localhost:${env.port}  (${env.nodeEnv})`);
  });
  startMqtt();
  startScheduler();

  // Tắt gọn khi nhấn Ctrl+C
  const shutdown = async () => {
    console.log("Đang tắt server...");
    server.close();
    stopScheduler();
    await stopMqtt();
    await stopDownstream();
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
