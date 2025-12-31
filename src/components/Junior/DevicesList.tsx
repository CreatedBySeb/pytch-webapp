import React from "react";
import { Badge, Button, ButtonGroup, Spinner } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { deviceManager, MicroBitDevice, MicroBitStatus } from "../../skulpt-connection/device-manager";
import { useStoreState } from "../../store";
import { AddSomethingSingleButton } from "./AddSomethingButton";

const useIdeTranslation = () => useTranslation("ide");

type DeviceItemProps = { device: MicroBitDevice };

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
  const pair = () => deviceManager.pairDevice();
  const devices = useStoreState((state) => state.devices.devices);

  return <>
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
