import * as alerts from "../services/alertService.js";

export const listRules = async (req, res) => res.json(await alerts.listAlertRules(req.user));
export const createRule = async (req, res) => res.status(201).json(await alerts.createAlertRule(req.body ?? {}, req.user));
export const updateRule = async (req, res) => res.json(await alerts.updateAlertRule(req.params.id, req.body ?? {}, req.user));
export const deleteRule = async (req, res) => {
  await alerts.deleteAlertRule(req.params.id, req.user);
  res.status(204).end();
};

export const list = async (req, res) => res.json(await alerts.listAlerts(req.user, req.query));
export const summary = async (req, res) => res.json(await alerts.alertSummary(req.user));
export const get = async (req, res) => res.json(await alerts.getAlert(req.params.id, req.user));
export const acknowledge = async (req, res) => res.json(await alerts.acknowledgeAlert(req.params.id, req.user));
