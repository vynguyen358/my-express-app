import * as auto from "../services/automationService.js";

export const listRules = async (req, res) => res.json(await auto.listRules(req.params.id, req.user));

export const createRule = async (req, res) =>
  res.status(201).json(await auto.createRule(req.params.id, req.body ?? {}, req.user));

export const updateRule = async (req, res) =>
  res.json(await auto.updateRule(req.params.id, req.params.ruleId, req.body ?? {}, req.user));

export const deleteRule = async (req, res) => {
  await auto.deleteRule(req.params.id, req.params.ruleId, req.user);
  res.status(204).end();
};

export const listSchedules = async (req, res) => res.json(await auto.listSchedules(req.params.id, req.user));

export const createSchedule = async (req, res) =>
  res.status(201).json(await auto.createSchedule(req.params.id, req.body ?? {}, req.user));

export const updateSchedule = async (req, res) =>
  res.json(await auto.updateSchedule(req.params.id, req.params.scheduleId, req.body ?? {}, req.user));

export const deleteSchedule = async (req, res) => {
  await auto.deleteSchedule(req.params.id, req.params.scheduleId, req.user);
  res.status(204).end();
};
