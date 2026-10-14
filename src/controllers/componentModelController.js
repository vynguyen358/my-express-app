import * as models from "../services/componentModelService.js";

export const list = async (req, res) => res.json(await models.listModels(req.query));

export const get = async (req, res) => res.json(await models.getModel(req.params.id));

export const create = async (req, res) => res.status(201).json(await models.createModel(req.body));

export const update = async (req, res) =>
  res.json(await models.updateModel(req.params.id, req.body));

export const remove = async (req, res) => {
  await models.deleteModel(req.params.id);
  res.status(204).end();
};
