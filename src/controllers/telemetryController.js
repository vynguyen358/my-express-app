import * as telemetry from "../services/telemetryService.js";

export const data = async (req, res) =>
  res.json(await telemetry.dataHistory(req.params.id, req.query, req.user));

export const control = async (req, res) =>
  res.json(await telemetry.controlHistory(req.params.id, req.query, req.user));

export const latest = async (req, res) =>
  res.json(await telemetry.latest(req.params.id, req.query, req.user));

export const status = async (req, res) =>
  res.json(await telemetry.status(req.params.id, req.user));
