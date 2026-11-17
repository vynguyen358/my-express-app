import { env } from "./config/env.js";
import { connectDB, disconnectDB } from "./config/db.js";
import app from "./app.js";
import { startMqtt, stopMqtt } from "./services/mqttService.js";
import { stopDownstream } from "./services/downstreamService.js";
import { startScheduler, stopScheduler } from "./services/automationService.js";
import { handleTelegramAction, startAlertJobs, stopAlertJobs } from "./services/alertService.js";
import { startTelegram, stopTelegram } from "./services/telegramService.js";
import { startRealtime, stopRealtime } from "./services/realtimeService.js";
import { getSettings } from "./services/settingsService.js";
import { purgeOldLogs } from "./services/auditService.js";

async function main() {
  await connectDB();
  await getSettings(); // nạp cấu hình hệ thống (thời gian offline, …)
  const server = app.listen(env.port, () => {
    console.log(`Server chạy tại http://localhost:${env.port}  (${env.nodeEnv})`);
  });
  startRealtime(server);
  startMqtt();
  startScheduler();
  startAlertJobs();
  startTelegram({ onAction: handleTelegramAction });
  const purge = setInterval(() => purgeOldLogs().catch((err) => console.error("[audit]", err.message)), 60 * 60 * 1000);
  purge.unref();

  // Tắt gọn khi nhấn Ctrl+C
  const shutdown = async () => {
    console.log("Đang tắt server...");
    await stopRealtime(); // đóng luôn HTTP server
    server.close();
    stopScheduler();
    stopAlertJobs();
    await stopTelegram();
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
