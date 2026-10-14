import * as types from "../services/deviceTypeService.js";

export const list = async (req, res) => res.json(await types.listTypes(req.query));

export const get = async (req, res) => res.json(await types.getType(req.params.id));

export const create = async (req, res) => res.status(201).json(await types.createType(req.body));

export const update = async (req, res) => res.json(await types.updateType(req.params.id, req.body));

export const remove = async (req, res) => {
  await types.deleteType(req.params.id);
  res.status(204).end();
};
