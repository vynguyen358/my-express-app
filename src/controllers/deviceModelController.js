import * as deviceModels from "../services/deviceModelService.js";

export const list = async (req, res) => res.json(await deviceModels.listDeviceModels(req.query));

export const get = async (req, res) =>
  res.json(await deviceModels.getDeviceModelDetail(req.params.id));

export const exportConfig = async (req, res) =>
  res.json(await deviceModels.exportDeviceModel(req.params.id));

export const create = async (req, res) =>
  res.status(201).json(await deviceModels.createDeviceModel(req.body));

export const update = async (req, res) =>
  res.json(await deviceModels.updateDeviceModel(req.params.id, req.body));

export const remove = async (req, res) => {
  await deviceModels.deleteDeviceModel(req.params.id);
  res.status(204).end();
};
