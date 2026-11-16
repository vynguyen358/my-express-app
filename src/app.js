import express from "express";
import cors from "cors";
import swaggerUi from "swagger-ui-express";
import routes from "./routes/index.js";
import { swaggerGroups, specForTag } from "./config/swagger.js";
import { notFound, errorHandler } from "./middlewares/error.js";
import { auditMiddleware } from "./services/auditService.js";

const app = express();

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Server Nhà thông minh đang hoạt động!");
});

for (const tag of swaggerGroups) {
  app.get(`/api-docs/${tag.toLowerCase()}.json`, (req, res) => res.json(specForTag(tag)));
}
app.use(
  "/api-docs",
  swaggerUi.serve,
  swaggerUi.setup(null, {
    explorer: true,
    swaggerOptions: {
      persistAuthorization: true,
      urls: swaggerGroups.map((tag) => ({
        name: tag,
        url: `/api-docs/${tag.toLowerCase()}.json`,
      })),
    },
  })
);
app.use("/api", auditMiddleware, routes);

app.use(notFound);
app.use(errorHandler);

export default app;
