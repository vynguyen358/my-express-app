import express from "express";
import cors from "cors";
import routes from "./routes/index.js";
import { notFound, errorHandler } from "./middlewares/error.js";

const app = express();

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Server Nhà thông minh đang hoạt động!");
});

app.use("/api", routes);

app.use(notFound);
app.use(errorHandler);

export default app;
