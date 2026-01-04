import { action, Action } from "easy-peasy";
import { MicroBitDevice } from "../skulpt-connection/device-manager";
import { IModuleImport } from "./project";

export const MICROBIT_IMPORT: IModuleImport = {
  as: "microbit",
  module: "pytch.microbit",
};

export interface Devices {
  active: string | null;
  devices: MicroBitDevice[];

  setActive: Action<Devices, string | null>;
  setDevices: Action<Devices, MicroBitDevice[]>;
}

export const devices: Devices = {
  active: null,
  devices: [],
  setActive: action((state, serial) => {
    state.active = serial;
  }),
  setDevices: action((state, devices) => {
    state.devices = devices;
  }),
};
