import * as places from "../services/placeService.js";

export const list = async (req, res) => res.json(await places.listPlaces(req.query, req.user));

export const tree = async (req, res) => res.json(await places.placeTree(req.query, req.user));

export const get = async (req, res) => res.json(await places.getPlace(req.params.id, req.user));

export const devices = async (req, res) =>
  res.json(await places.listPlaceDevices(req.params.id, req.query, req.user));

export const create = async (req, res) =>
  res.status(201).json(await places.createPlace(req.body, req.user));

export const update = async (req, res) =>
  res.json(await places.updatePlace(req.params.id, req.body, req.user));

export const remove = async (req, res) => {
  await places.deletePlace(req.params.id, req.user);
  res.status(204).end();
};
