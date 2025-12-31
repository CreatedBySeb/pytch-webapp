import React, { useMemo } from "react";
import { Alert, Badge, Button, ButtonGroup, Spinner } from "react-bootstrap";
import { Trans, useTranslation } from "react-i18next";
import { deviceManager, MicroBitDevice, MicroBitStatus } from "../../skulpt-connection/device-manager";
import { useStoreActions, useStoreState } from "../../store";
import { AddSomethingSingleButton } from "./AddSomethingButton";
import { IModuleImport } from "../../model/project";

const useIdeTranslation = () => useTranslation("ide");

type DeviceItemProps = { device: MicroBitDevice };

const MICROBIT_IMPORT: IModuleImport = { as: "microbit", module: "pytch.microbit" };

const DeviceItem: React.FC<DeviceItemProps> = ({ device }) => {
  const { t } = useIdeTranslation();
  const activeDevice = useStoreState((state) => state.devices.active);
  const active = device.serialNumber === activeDevice;
  const disabled = active || device.status !== MicroBitStatus.READY;

  const setActive = () => deviceManager.setActive(device.serialNumber);
  const disconnect = () => deviceManager.disconnect(device.serialNumber);
  const forget = () => deviceManager.disconnect(device.serialNumber, true);

  let connecting = false;
  let status: string;
  let statusStyle: string;

  if (active) {
    status = t("info.devices.statuses.active");
    statusStyle = "primary";
  } else {
    switch (device.status) {
      case MicroBitStatus.ERRORED:
        status = t("info.devices.statuses.errored");
        statusStyle = "danger";
        break;

      case MicroBitStatus.PENDING:
      case MicroBitStatus.CONNECTED:
        connecting = true;
        status = t("info.devices.statuses.connecting");
        statusStyle = "secondary";
        break;

      case MicroBitStatus.READY:
        status = t("info.devices.statuses.ready");
        statusStyle = "success";
        break;
    }
  }

  return <li>
    micro:bit
    <span>(<code>{device.serialNumber.slice(-8)}</code>)</span>
    <Badge bg="secondary">V{device.revision.join(".")}</Badge>
    {
      (connecting) ? (
        <Spinner animation="border" role="status" size="sm">
          <span className="visually-hidden">{ status }</span>
        </Spinner>
      ) : (
        <Badge bg={statusStyle}>{status}</Badge>
      )
    }

    <ButtonGroup aria-label={t("info.devices.device-controls.aria-label")}>
      <Button variant="outline-primary" disabled={disabled} onClick={setActive}>
        {t("info.devices.device-controls.make-active")}
      </Button>
      <Button variant="outline-danger" onClick={disconnect}>
        {t("info.devices.device-controls.disconnect")}
      </Button>
      <Button variant="outline-danger" onClick={forget}>
        {t("info.devices.device-controls.forget")}
      </Button>
    </ButtonGroup>
  </li>;
};

export const DevicesList = () => {
  const { t } = useIdeTranslation();

  const activeDevice = useStoreState((state) => state.devices.active);
  const devices = useStoreState((state) => state.devices.devices);
  const program  = useStoreState((state) => state.activeProject.project.program);
  const imports = useStoreState((state) => state.activeProject.moduleImports);

  const addImport = useStoreActions((actions) => actions.activeProject.addModuleImport);
  const pair = () => deviceManager.pairDevice();

  const hasImport = useMemo(() => {
    if (program.kind === "per-method") return true;
    return imports.find(({ module }) => module === "pytch.microbit") !== undefined;
  }, [imports]);

  const microbitModule = <code>pytch.microbit</code>;

  return <>
    { activeDevice && !hasImport && (
      <Alert variant="warning">
        <span>
          <Trans
            i18nKey="info.devices.hints.no-import"
            ns="ide"
            components={{ microbitModule }}
          />
        </span>
        <Button variant="outline-primary" onClick={() => addImport(MICROBIT_IMPORT)}>
          {t("info.devices.add-import")}
        </Button>
      </Alert>
    ) }
    { hasImport && !activeDevice && (
      <Alert variant="warning">
        <span>
          <Trans
            i18nKey="info.devices.hints.no-device"
            ns="ide"
            components={{ microbitModule }}
          />
        </span>
      </Alert>
    ) }
    { !hasImport && !activeDevice && (
      <Alert variant="secondary">
        <span>
          {t("info.devices.hints.no-device-or-import")}
        </span>
      </Alert>
    ) }
    <ul>
      {
        devices.map((d) => <DeviceItem key={d.serialNumber} device={d} />)
      }
    </ul>

    <AddSomethingSingleButton
      what="device"
      label={t("info.devices.pair")}
      onClick={pair}
    />
  </>
}
