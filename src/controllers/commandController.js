import * as commands from "../services/commandService.js";
import { pauseAutomation } from "../services/automationService.js";

// Điều khiển tay trên web: tạm ngắt tự động hóa của thiết bị
export const send = async (req, res) => {
  const command = await commands.sendCommand(req.params.id, req.body ?? {}, req.user);
  await pauseAutomation(command.device_id);
  res.status(201).json(command);
};

export const list = async (req, res) =>
  res.json(await commands.listCommands(req.params.id, req.query, req.user));
