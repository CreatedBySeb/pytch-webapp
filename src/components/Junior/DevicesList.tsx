import { Badge, Button, ButtonGroup, Spinner } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { deviceManager, MicroBitStatus } from "../../skulpt-connection/device-manager";
import { useStoreState } from "../../store";
import { AddSomethingSingleButton } from "./AddSomethingButton";

const useIdeTranslation = () => useTranslation("ide");

export const DevicesList = () => {
  const { t } = useIdeTranslation();
  const pair = () => deviceManager.pairDevice();
  const activeDevice = useStoreState((state) => state.devices.active);
  const devices = useStoreState((state) => state.devices.devices);

  return <>
    <ul>
      {
        devices.map((d) => {
          const active = d.serialNumber === activeDevice;
          const disabled = active || d.status !== MicroBitStatus.READY;

          let connecting = false;
          let status: string;
          let statusStyle: string;

          if (active) {
            status = t("info.devices.statuses.active");
            statusStyle = "primary";
          } else {
            switch (d.status) {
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

          return <li key={d.serialNumber}>
            micro:bit
            <span>(<code>{d.serialNumber.slice(-8)}</code>)</span>
            <Badge bg="secondary">V{d.revision.join(".")}</Badge>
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
              <Button variant="outline-primary" disabled={disabled} onClick={() => deviceManager.setActive(d.serialNumber)}>
                {t("info.devices.device-controls.make-active")}
              </Button>
              <Button variant="outline-danger" onClick={() => deviceManager.disconnect(d.serialNumber)}>
                {t("info.devices.device-controls.disconnect")}
              </Button>
              <Button variant="outline-danger" onClick={() => deviceManager.disconnect(d.serialNumber, true)}>
                {t("info.devices.device-controls.forget")}
              </Button>
            </ButtonGroup>
          </li>;
        })
      }
    </ul>

    <AddSomethingSingleButton
      what="device"
      label={t("info.devices.pair")}
      onClick={pair}
    />
  </>
}
