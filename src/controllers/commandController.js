import * as commands from "../services/commandService.js";

export const send = async (req, res) =>
  res.status(201).json(await commands.sendCommand(req.params.id, req.body ?? {}, req.user));

export const list = async (req, res) =>
  res.json(await commands.listCommands(req.params.id, req.query, req.user));
