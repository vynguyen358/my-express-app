import * as devices from "../services/deviceService.js";
import { getDeviceOwnerInfo, installDevice } from "../services/staffService.js";

export const install = async (req, res) => res.status(201).json(await installDevice(req.user, req.body));

export const ownerInfo = async (req, res) => res.json(await getDeviceOwnerInfo(req.params.id));

export const list = async (req, res) => res.json(await devices.listDevices(req.query, req.user));

export const get = async (req, res) => res.json(await devices.getDeviceDetail(req.params.id));

export const create = async (req, res) => res.status(201).json(await devices.createDevices(req.body));

export const update = async (req, res) =>
  res.json(await devices.updateDevice(req.params.id, req.body));

export const remove = async (req, res) => {
  await devices.deleteDevice(req.params.id);
  res.status(204).end();
};

export const register = async (req, res) =>
  res.status(201).json(await devices.registerDevice(req.user, req.body));

export const mine = async (req, res) => res.json(await devices.listMyDevices(req.user));

export const unregister = async (req, res) =>
  res.json(await devices.unregisterDevice(req.params.id, req.user));
