import React, { useEffect, useMemo } from "react";
import Alert from "react-bootstrap/Alert";
import Badge from "react-bootstrap/Badge";
import Button from "react-bootstrap/Button";
import ButtonGroup from "react-bootstrap/ButtonGroup";
import Spinner from "react-bootstrap/Spinner";
import { Trans, useTranslation } from "react-i18next";
import { MICROBIT_IMPORT } from "../../model/devices";
import {
  deviceManager, MicroBitDevice, MicroBitErrorReason, MicroBitStatus
} from "../../skulpt-connection/device-manager";
import { useStoreActions, useStoreState } from "../../store";
import { useMissingDevice, useMissingMicroBitImport } from "../hooks/devices";
import { AddSomethingSingleButton } from "./AddSomethingButton";

const useIdeTranslation = () => useTranslation("ide");

const DeviceAlert: React.FC = () => {
  const { t } = useIdeTranslation();

  const activeDevice = useStoreState((state) => state.devices.active);
  const devices = useStoreState((state) => state.devices.devices);
  const missingDevice = useMissingDevice();
  const missingImport = useMissingMicroBitImport();

  const deviceWithError = useMemo(() => {
    return devices.find((d) => d.status === MicroBitStatus.ERRORED);
  }, [devices]);

  const onlyUnsupported = useMemo(() => {
    if (activeDevice || !devices.length) return false;
    return devices.every((d) => d.status === MicroBitStatus.UNSUPPORTED);
  }, [activeDevice, devices]);

  const addImport = useStoreActions((actions) => {
    return actions.activeProject.addModuleImport;
  });

  const microbitModule = <code>pytch.microbit</code>;

  if (deviceWithError) {
    const identifier = <code>{deviceWithError.identifier}</code>;

    let errorKey: "busy" | "dap_corrupt" | "no_response" | "unknown";

    switch (deviceWithError.errorReason) {
      case MicroBitErrorReason.BUSY:
        errorKey = "busy";
        break;

      case MicroBitErrorReason.DAP_STATE:
        errorKey = "dap_corrupt";
        break;

      case MicroBitErrorReason.NO_RESPONSE:
        errorKey = "no_response";
        break;

      default:
        errorKey = "unknown";
        break;
    }

    return <Alert variant="danger">
      <span>
        <Trans
          i18nKey={`info.devices.errors.${errorKey}`}
          ns="ide"
          components={{ identifier }}
        />
      </span>
    </Alert>;
  } else if (onlyUnsupported) {
    return <Alert variant="warning">
      {t("info.devices.hints.unsupported")}
    </Alert>
  } else if (missingDevice) {
    return <Alert variant="warning">
      <span>
        <Trans
          i18nKey="info.devices.hints.no-device"
          ns="ide"
          components={{ microbitModule }}
        />
      </span>
    </Alert>;
  } else if (missingImport) {
    return <Alert variant="warning">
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
    </Alert>;
  } else if (!activeDevice) {
    return <Alert variant="secondary">
      <span>
        {t("info.devices.hints.no-device-or-import")}
      </span>
    </Alert>;
  }
};

type DeviceItemProps = { device: MicroBitDevice };

const DeviceItem: React.FC<DeviceItemProps> = ({ device }) => {
  const { t } = useIdeTranslation();
  const activeDevice = useStoreState((state) => state.devices.active);
  const active = device.serialNumber === activeDevice;
  const disabled = active || device.status !== MicroBitStatus.READY;
  const flashing = device.status === MicroBitStatus.FLASHING;
  const unsupported = device.status === MicroBitStatus.UNSUPPORTED;

  const setActive = () => deviceManager.setActive(device.serialNumber);
  const disconnect = () => deviceManager.disconnect(device.serialNumber);
  const forget = () => deviceManager.disconnect(device.serialNumber, true);
  const flash = () => device.flash();

  let connecting = false;
  let status: string;
  let statusStyle: string;

  if (active) {
    status = t("info.devices.statuses.active");
    statusStyle = "primary";
  } else {
    switch (device.status) {
      case MicroBitStatus.UNSUPPORTED:
        status = t("info.devices.statuses.unsupported");
        statusStyle = "secondary";
        break;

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

      case MicroBitStatus.FLASHING:
        connecting = true;
        status = "Flashing";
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
    <span>(<code>{device.identifier}</code>)</span>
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
    {
      (device.updatable) && (
        <Badge bg="warning">
          {t("info.devices.statuses.needs-update")}
        </Badge>
      )
    }

    <ButtonGroup aria-label={t("info.devices.device-controls.aria-label")}>
      { !unsupported &&
        <>
          <Button variant="outline-primary" disabled={disabled} onClick={setActive}>
            {t("info.devices.device-controls.make-active")}
          </Button>
          <Button variant="outline-warning" disabled={flashing} onClick={flash}>
            {t("info.devices.device-controls.flash")}
          </Button>
          <Button variant="outline-danger" onClick={disconnect}>
            {t("info.devices.device-controls.disconnect")}
          </Button>
        </>
      }
      <Button variant="outline-danger" onClick={forget}>
        {t("info.devices.device-controls.forget")}
      </Button>
    </ButtonGroup>
  </li>;
};

export const DevicesList = () => {
  const { t } = useIdeTranslation();

  const devices = useStoreState((state) => state.devices.devices);
  const pair = () => deviceManager.pairDevice();

  // Since this component is always loaded when the IDE is, having a zero-
  // dependencies useEffect causes the scan to trigger only when the IDE is
  // initially loaded for a project
  useEffect(() => {
    deviceManager.scan();
  }, [])

  return <>
    <DeviceAlert />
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
