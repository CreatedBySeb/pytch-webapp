/* eslint-disable @typescript-eslint/no-unused-vars */
/// <reference types="cypress" />

import { deIndent } from "../common/utils";
import { ResetDatabaseOptions } from "../support/types";
import { assertHatBlockLabels, ScriptOps, selectSprite } from "./junior/utils";
import { interceptGetAsNotFound } from "./utils";

/** The baud rate used by the webapp */
const BAUD_RATE = 115200;
/**
 * How long to wait when testing a handshake timeout
 *
 * Handshake retries 8 times, 2000ms apart, so 20,000ms should be comfortable
 */
const HANDSHAKE_TEST_TIMEOUT = 20_000;
/** Alert message expected when micro:bit code is used but there is no device */
const IMPORT_BUT_NO_DEVICE_WARNING = "You have imported the pytch.microbit module, but have no micro:bit device active";
/** Hint expected when there is no device and micro:bit code is not used */
const NO_ACTIVE_HINT = "There is no micro:bit device active"
/**
 * Padding between the revision and the discriminator in a micro:bit serial
 * number
 */
const SERIAL_PAD = "0".repeat(36);
/** The alert error reason for when an unknown error has occurred */
const UNKNOWN_DEVICE_ERROR = "appears to be having a problem";

/**
 * A mock for `USBDevice` and `DAPLink` functionality used by the webapp, which
 * is provided in place of `USBDevice` by {@link FakeUSB}.
 */
class FakeUSBDevice extends EventTarget {
  /**
   * Marker for the `DeviceManager` to recognise this is not a real device
   * and instantiate a `MockDevice` rather than a `MicroBitDevice`
   */
  public readonly _mock: boolean = true;
  /**
   * The baud rate set using {@link setSerialBaudrate}, undefined if it hasn't
   * been called yet
   */
  public baudRate?: number;
  /**
   * The error message to throw when {@link connect} is called, defaults to
   * undefined which causes no error to be thrown
   */
  public connectError?: string;
  /** If {@link forget} has been called on the device */
  public forgotten: boolean = false;
  /**
   * The `BufferSource` used when {@link flash} was called, undefined if it
   * hasn't been called yet
   */
  public flashedBuffer?: BufferSource;
  /** Whether a call to {@link flash} should succeed, defaults to true */
  public flashSucceeds: boolean = true;
  /**
   * Whether the device should respond to handshake (`hello`) commands, defaults
   * to true
   */
  public handshakeSucceeds: boolean = true;
  /**
   * The messages received via {@link serialWrite} so far, including trailing
   * newlines
   */
  public messages: string[] = [];
  /**
   * The number of times {@link reset} has been called on the device, increments
   * even if {@link resetSucceeds} is set to false
   */
  public resetCount: number = 0;
  /** Whether calls to {@link reset} should succeed, defaults to true */
  public resetSucceeds: boolean = true;
  /**
   * A queue of responses to reply with when a command is sent to the device,
   * excluding newlines
   */
  public responses: string[] = [];
  /**
   * A reference to the `MockDevice` in the device manager, set by the webapp
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public pytchDevice: any;
  /** The serial number set during construction */
  public serialNumber: string;
  /**
   * Whether calls to {@link setSerialBaudrate} should succeed, defaults to true
   */
  public setSerialBaudrateSucceeds: boolean = true;

  private webusb: FakeWebUSB;

  /**
   * The last 8 characters of {@link serialNumber}, used as an identifier in the
   * webapp
   */
  public get discriminator(): string {
    return this.serialNumber.slice(-8);
  }

  constructor(webusb: FakeWebUSB, serial: string) {
    super();
    this.webusb = webusb;
    this.serialNumber = serial;
  }

  /** Mock for `DAPLink#connect` */
  public async connect() {
    // Wait three seconds to allow messages to show
    this.sleep(3000);

    if (this.connectError) {
      throw this.webusb.fakeError(this.connectError + " (Mocked)");
    }
  }

  /** Mock for `DAPLink#flash` */
  public async flash(buffer: BufferSource): Promise<void> {
    this.flashedBuffer = buffer;

    // Wait three seconds to allow messages to show
    this.sleep(3000);

    if (!this.flashSucceeds) {
      throw this.webusb.fakeError("Mock flash failure");
    }
  }

  /** Mock for `USBDevice#forget`  */
  public forget() {
    this.forgotten = true;
  }

  /** Mock for `DAPLink#reset` */
  public async reset() {
    this.resetCount += 1;

    if (!this.resetSucceeds) {
      throw this.webusb.fakeError("Mock reset failure");
    }

    return true;
  }

  /**
   * Testing helper to send data to the serial handler with a trailing newline
   *
   * @param data The exact string to send, excluding the trailing newline
   */
  public async sendEvent(data: string) {
    this.pytchDevice.serialHandler(data + "\n");
  }

  /** Mock for `DAPLink#serialWrite` */
  public async serialWrite(data: string) {
    this.messages.push(data);

    if (data.startsWith("hello")) {
      if (!this.handshakeSucceeds) return;

      this.pytchDevice.serialHandler("ok|microbit|2.1.1|0.1\n");
      return;
    } else if (data.startsWith("reset")) {
      this.pytchDevice.serialHandler("ok\n");
      return;
    }

    const response = this.responses.shift();

    if (response) {
      this.pytchDevice.serialHandler(response + "\n");
    }
  }

  /** Mock for `DAPLink#setSerialBaudrate */
  public async setSerialBaudrate(rate: number) {
    if (!this.setSerialBaudrateSucceeds) {
      throw this.webusb.fakeError("Mock set baud rate failure");
    }

    this.baudRate = rate;
  }

  /**
   * Internal helper to sleep for a certain number of milliseconds using
   * `setTimeout` within the test's window
   */
  private async sleep(timeout: number): Promise<void> {
    await new Promise((resolve) => {
      this.webusb.window.setTimeout(resolve, timeout);
    });
  }
}

/** A mock for `USB` provided by the WebUSB API */
class FakeWebUSB extends EventTarget {
  /** The devices to return when {@link getDevices} is called */
  public devices: FakeUSBDevice[] = [];
  /**
   * A queue of devices to return when {@link requestDevice} is called, a
   * `NotFoundError` will be thrown if {@link requestDevice} is called while the
   * queue is empty
   */
  public pendingPair: FakeUSBDevice[] = [];
  /**
   * The window the test is running inside of, only available while the test is
   * running
   */
  declare window: Window & typeof globalThis;
  /** An internal counter used for assigning unique serial numbers */
  private increment: number = 0;

  /**
   * Helper to connect a new device and emit the `USB` `"connect"` event
   * @param device The device to connect
   */
  public connect(device: FakeUSBDevice) {
    this.devices.push(device);

    const event = new Event("connect");
    Object.assign(event, { device });
    this.dispatchEvent(event);
  }

  /**
   * Helper to create a {@link FakeUSBDevice} for this {@link FakeWebUSB}
   * instance
   *
   * @param revision The serial revision of the board, defaults to 9906 which is
   *  V2.21
   * @returns The created {@link FakeUSBDevice}
   */
  public createDevice(revision: string = "9906"): FakeUSBDevice {
    this.increment += 1;
    return new FakeUSBDevice(
      this,
      [revision, SERIAL_PAD, this.increment.toString(16).padStart(8, "0")]
        .join("")
    );
  }

  /**
   * Creates a number of {@link FakeUSBDevice} instances using the default
   * revision
   *
   * @param count The number of devices to create
   * @returns An array of {@link FakeUSBDevice}
   */
  public createDevices(count: number): FakeUSBDevice[] {
    return [...Array(count).keys()].map(() => this.createDevice());
  }

  /**
   * Helper to disconnect a specific device and emit the `USB` `"disconnect"`
   * event
   *
   * @param device The device to disconnect
   */
  public disconnect(device: FakeUSBDevice): void {
    this.devices = this.devices.filter((d) => d != device);

    const event = new Event("disconnect");
    Object.assign(event, { device });
    this.dispatchEvent(event);
  }

  /**
   * Creates an Error object in the context of the test window so that it can
   * pass instanceof checks
   *
   * @param message The message to pass through to the error
   * @param name The error's name, defaults to 'Error'
   * @returns An error in the context of the window
   */
  public fakeError(
    message: string,
    name: string = "Error",
  ): Error {
    const e = new this.window.Error(message);
    e.name = name;
    return e;
  }

  /** Mock for `USB#getDevices` */
  public getDevices() {
    return Promise.resolve(this.devices);
  }

  /** Mock for `USB#requestDevice` */
  public async requestDevice() {
    const device = this.pendingPair.shift();

    if (device) {
      this.devices.push(device);
      return device;
    }

    throw this.fakeError(
      "Failed to execute 'requestDevice' on 'USB': No device selected.",
      "NotFoundError",
    );
  }
}

/**
 * Creates a {@link FakeWebUSB} instance and returns the
 * {@link ResetDatabaseOptions} to attach it before the window loads
 *
 * @returns A tuple of the {@link FakeWebUSB} instance and the options
 */
function mockWebUSB() {
  const webusb = new FakeWebUSB();

  const options: ResetDatabaseOptions = {
    beforeLoadActions: [
      (window) => {
        webusb.window = window;

        Object.defineProperty(window.navigator, "usb", {
          value: webusb,
        });
      },
    ],
  };

  return [webusb, options] as const;
}

/**
 * Sets up a new project with the provided choices
 *
 * @param buttons The buttons to click in the create project modal, e.g. `"With
 *  micro:bit code"`
 */
function setupProject(buttons: string[] = []) {
  cy.contains("My projects").click();
  cy.contains("Create new").click();
  buttons.forEach((button) => cy.get("button").contains(button).click());
  cy.contains("Create project").click();

  cy.get(".ReadOnlyOverlay").should("not.exist");
  cy.get("div.modal.show").should("not.exist");
}


/**
 * Clicks on the Devices tab and ensures it is open
 */
function openDevicesPane() {
  cy.get(".nav-link")
    .contains("button", "Devices")  // Ensure we get the button, not the span
    .as("devices-tab")
    .click();

  cy.get("@devices-tab")
    .should("have.class", "active");

  cy.get(".DevicesPane")
    .as("devices-pane")
    .should("be.visible");
}

/**
 * Asserts an alert with the specified contents is present in the devices pane
 * @param contents The substring to check for
 */
function devicesHasAlert(contents: string) {
  cy.get("@devices-pane")
    .contains(".alert", contents)
    .should("exist");
}

/**
 * Asserts the devices pane contains a specific micro:bit entry and registers
 * an alias for `microbit-${discriminator}`
 *
 * @param device The corresponding FakeUSBDevice to check for
 * @returns A `Cypress.Chainable` on the corresponding `li`
 */
function shouldHaveMicroBit(device: FakeUSBDevice): Cypress.Chainable {
  return cy.get("@devices-pane")
    .contains("li", device.discriminator)
    .as(`microbit-${device.discriminator}`)
    .should("contain", "micro:bit")
    .should("exist");
}

/**
 * Asserts the entry for a specific device has a specific badge
 *
 * Assumes {@link shouldHaveMicroBit} was called first to register the alias
 *
 * @param device The corresponding FakeUSBDevice to check for
 * @param badge The text of the badge to check for
 * @returns A `Cypress.Chainable` on the corresponding `.badge`
 */
function shouldHaveBadge(
  device: FakeUSBDevice,
  badge: "Ready" | "Active" | "Error" | "Unsupported",
  timeout?: number,
): Cypress.Chainable {
  const options: Partial<Cypress.Timeoutable> = (timeout) ? { timeout } : {};

  return cy.get(`@microbit-${device.discriminator}`)
    .contains(".badge", badge, options)
    .should("exist");
}

/**
 * Asserts a specific toast was displayed
 *
 * Should generally be your first assertion as toasts vanish quickly and other
 * assertions may not be fulfilled until it disappears, which will cause
 * flakiness
 *
 * @param contents The substring to check for
 */
function hasToast(contents: string) {
  cy.get(".toast")
    .contains(contents)
    .should("exist");
}

it("shows message when WebUSB unsupported", () => {
  cy.pytchExactlyOneProject({
    beforeLoadActions: [
      (window) => {
        // Simulate lack of WebUSB support in Chrome
        // @ts-expect-error `usb` can be deleted from prototype
        delete window.Navigator.prototype.usb;
      },
    ]
  });

  openDevicesPane();

  cy.get(".DevicesPane")
    .contains("Unfortunately, devices are not supported in your browser")
    .should("exist");
});

context("connecting micro:bits", () => {
  it("fails gracefully when no device is selected to pair", () => {
    const [_, options] = mockWebUSB();
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    devicesHasAlert(NO_ACTIVE_HINT);

    cy.get(".DevicesPane .add-device").click();

    devicesHasAlert(NO_ACTIVE_HINT);
  });

  it("pairs a device when one is selected", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.pendingPair.push(usbDevice);
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    devicesHasAlert(NO_ACTIVE_HINT);

    cy.get(".DevicesPane .add-device").click();

    shouldHaveMicroBit(usbDevice)
    shouldHaveBadge(usbDevice, "Active");

    cy.should(() => expect(usbDevice.baudRate).equals(BAUD_RATE));
    cy.should(() => expect(usbDevice.resetCount).greaterThan(0));
  });

  it("connects automatically to a paired device on load", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(usbDevice);
    shouldHaveBadge(usbDevice, "Active");

    cy.should(() => {
      expect(usbDevice.baudRate).equals(BAUD_RATE);
      expect(usbDevice.resetCount).greaterThan(0);
    });
  });

  it("connects automatically to a paired device when attached", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    devicesHasAlert(NO_ACTIVE_HINT);

    cy.then(() => webusb.connect(usbDevice));

    shouldHaveMicroBit(usbDevice);
    shouldHaveBadge(usbDevice, "Active");

    cy.should(() => {
      expect(usbDevice.baudRate).equals(BAUD_RATE);
      expect(usbDevice.resetCount).greaterThan(0);
    });
  });

  [
    ["device is busy", "Unable to claim interface", "is in use by another tab or application"],
    ["DAP state is corrupt", "Bad response for 8 -> 17", "is stuck, you will need to re-connect it"],
    ["unknown connection failure", "Unexpected error", UNKNOWN_DEVICE_ERROR],
  ].forEach(([suffix, error, alert]) => {
    it(`displays error when ${suffix}`, () => {
      const [webusb, options] = mockWebUSB();
      const usbDevice = webusb.createDevice();
      usbDevice.connectError = error;
      webusb.devices = [usbDevice];
      cy.pytchExactlyOneProject(options);

      openDevicesPane();

      shouldHaveMicroBit(usbDevice);
      shouldHaveBadge(usbDevice, "Error");

      devicesHasAlert(
        `A micro:bit device (${usbDevice.discriminator}) ${alert}`,
      );

      cy.should(() => {
        expect(usbDevice.baudRate).equals(undefined);
        expect(usbDevice.resetCount).equals(0);
      });
    });
  });

  it("displays error when setting baud rate fails", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    usbDevice.setSerialBaudrateSucceeds = false;
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(usbDevice);
    shouldHaveBadge(usbDevice, "Error");

    devicesHasAlert(
      `A micro:bit device (${usbDevice.discriminator}) ${UNKNOWN_DEVICE_ERROR}`,
    );

    cy.should(() => {
      expect(usbDevice.baudRate).equals(undefined);
      expect(usbDevice.resetCount).equals(0);
    });
  });

  it("displays error when resetting fails", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    usbDevice.resetSucceeds = false;
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(usbDevice);
    shouldHaveBadge(usbDevice, "Error");

    devicesHasAlert(
      `A micro:bit device (${usbDevice.discriminator}) ${UNKNOWN_DEVICE_ERROR}`,
    );

    cy.should(() => {
      expect(usbDevice.baudRate).equals(BAUD_RATE);
      expect(usbDevice.resetCount).equals(1);
    });
  });

  it("displays error when handshake fails", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    usbDevice.handshakeSucceeds = false;
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(usbDevice);
    shouldHaveBadge(usbDevice, "Error", HANDSHAKE_TEST_TIMEOUT);

    devicesHasAlert(
      `A micro:bit device (${usbDevice.discriminator}) is not responding`,
    );

    cy.should(() => {
      expect(usbDevice.baudRate).equals(BAUD_RATE);
      expect(usbDevice.resetCount).equals(1);
    });
  });

  it("connects to multiple devices", () => {
    const [webusb, options] = mockWebUSB();
    const [firstDevice, secondDevice] = webusb.createDevices(2);
    webusb.devices = [firstDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(firstDevice);
    shouldHaveBadge(firstDevice, "Active");

    cy.then(() => webusb.connect(secondDevice));

    shouldHaveMicroBit(secondDevice);
    shouldHaveBadge(secondDevice, "Ready");
    shouldHaveBadge(firstDevice, "Active");
  });
});

context("micro:bit management", () => {
  it("disconnects a paired device", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(usbDevice)
      .contains("button", "Disconnect")
      .click();

    cy.get(".DevicesPane li").should("not.exist");

    cy.should(() => {
      expect(usbDevice.forgotten).equals(false);
    });

    devicesHasAlert(NO_ACTIVE_HINT);
  });

  it("disconnects a device when detached", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(usbDevice);

    cy.then(() => webusb.disconnect(usbDevice));

    cy.get(".DevicesPane li").should("not.exist");

    devicesHasAlert(NO_ACTIVE_HINT);
  });

  it("forgets a paired device", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(usbDevice)
      .contains("button", "Forget")
      .click();

    cy.get(".DevicesPane li").should("not.exist");

    cy.should(() => {
      expect(usbDevice.forgotten).equals(true);
    });
  });

  it("can swap active device", () => {
    const [webusb, options] = mockWebUSB();
    const [firstDevice, secondDevice] = webusb.createDevices(2);
    webusb.devices = [firstDevice, secondDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(firstDevice);
    shouldHaveBadge(firstDevice, "Active");

    shouldHaveMicroBit(secondDevice);
    shouldHaveBadge(secondDevice, "Ready");

    cy.get(`@microbit-${secondDevice.discriminator}`)
      .contains("button", "Make Active")
      .click();

    shouldHaveBadge(secondDevice, "Active");
    shouldHaveBadge(firstDevice, "Ready");
  });

  it.only("limits control to active device", () => {
    const [webusb, options] = mockWebUSB();
    const [firstDevice, secondDevice] = webusb.createDevices(2);
    webusb.devices = [firstDevice, secondDevice];
    cy.pytchResetDatabase(options);
    setupProject(["Without example code"]);

    cy.contains("button", "Add script").click();
    ScriptOps.selectHatBlock("green-flag");
    cy.get("button").contains("OK").click();

    cy.contains("button", "Add script").click();
    cy.get("li.nav-item").contains("micro:bit").click();
    ScriptOps.selectHatBlock("microbit:button");
    cy.get("button").contains("OK").click();

    assertHatBlockLabels([
      "when green flag clicked",
      "when a button is pressed",
    ]);

    cy.get("textarea").eq(0).focus();
    cy.pytchSendKeysToApp(`microbit.scroll_text("Hello!")`);

    cy.get("textarea").eq(1).focus();
    cy.pytchSendKeysToApp(`print("Button pressed")`);

    cy.pytchBuild();
    cy.pytchShouldHaveBuiltWithoutErrors();

    cy.should(() => {
      expect(firstDevice.messages.length).greaterThan(2);
      expect(firstDevice.messages).includes("scroll|Hello!|False|False\n");
      expect(secondDevice.messages.length).lessThan(3);
      expect(secondDevice.messages).not.includes("scroll|Hello!|False|False\n");
    });

    cy.then(() => {
      secondDevice.sendEvent("button|a");
    });

    cy.pytchStdoutShouldEqual("");

    cy.then(() => {
      firstDevice.sendEvent("button|a");
    });

    cy.pytchStdoutShouldContain("Button pressed");
  });

  it("flashes a device", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(usbDevice)
      .contains("button", "Flash")
      .click();

    devicesHasAlert(NO_ACTIVE_HINT);

    shouldHaveBadge(usbDevice, "Active");

    cy.should(() => {
      expect(usbDevice.flashedBuffer).not.equals(undefined);
    });
  });

  it("handles fetch failure during flash", () => {
    interceptGetAsNotFound("*.hex");

    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(usbDevice)
      .contains("button", "Flash").click();

    hasToast("Failed to retrieve HEX file for micro:bit");
    devicesHasAlert(NO_ACTIVE_HINT);
    shouldHaveBadge(usbDevice, "Ready");

    cy.should(() => {
      expect(usbDevice.flashedBuffer).equals(undefined);
    });
  });

  it("handles device failure during flash", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    usbDevice.flashSucceeds = false;
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(usbDevice)
      .contains("button", "Flash")
      .click();

    shouldHaveBadge(usbDevice, "Error");

    devicesHasAlert(
      `A micro:bit device (${usbDevice.discriminator}) ${UNKNOWN_DEVICE_ERROR}`,
    );

    cy.should(() => {
      expect(usbDevice.flashedBuffer).not.equals(undefined);
    });
  });

  it("handles device unresponsive after flash", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    shouldHaveMicroBit(usbDevice);
    shouldHaveBadge(usbDevice, "Active");

    cy.then(() => usbDevice.handshakeSucceeds = false);

    cy.get(`@microbit-${usbDevice.discriminator}`)
      .contains("button", "Flash")
      .click();

    devicesHasAlert(NO_ACTIVE_HINT);

    shouldHaveBadge(usbDevice, "Error", HANDSHAKE_TEST_TIMEOUT)

    devicesHasAlert(
      `A micro:bit device (${usbDevice.discriminator}) is not responding`,
    );

    cy.should(() => {
      expect(usbDevice.flashedBuffer).not.equals(undefined);
    });
  });

  ([
    ["0000", "V0.0", false],
    ["9900", "V1.3", false],
    ["9901", "V1.5", true],
    ["9903", "V2.0", true],
    ["9904", "V2.0", true],
    ["9905", "V2.20", true],
    ["9906", "V2.21", true],
  ] as const).forEach(([serial, revision, supported]) => {
    it(`maps board revision correctly (${serial})`, () => {
      const [webusb, options] = mockWebUSB();
      const usbDevice = webusb.createDevice(serial);
      webusb.devices = [usbDevice];
      cy.pytchExactlyOneProject(options);

      openDevicesPane();

      shouldHaveMicroBit(usbDevice)
        .contains(".badge", revision)
        .should("exist");

      if (supported) {
        cy.get(`@microbit-${usbDevice.discriminator}`)
          .contains("Unsupported")
          .should("not.exist");

        shouldHaveBadge(usbDevice, "Active");
      } else {
        shouldHaveBadge(usbDevice, "Unsupported");
        devicesHasAlert("The attached micro:bit is not supported by Pytch");
      }
    });
  });
});

context("devices pane hints and warnings", () => {
  it("shows hint when no device is connected", () => {
    const [_, options] = mockWebUSB();
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    devicesHasAlert(NO_ACTIVE_HINT)
  });

  it("show import hint when device is connected but not used in flat", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    cy.get(".DevicesPane .alert")
      .contains("You have a micro:bit connected, but have not yet imported")
      .as("import-hint")
      .should("exist");

    cy.get(".DevicesPane").contains("button", "Add import").click();

    cy.get(".DevicesPane .alert").should("not.exist");
    cy.pytchCodeTextShouldContain("import pytch.microbit as microbit");
  });

  it("shows warning when pytch.microbit is used but no device is connected (per-method - code)", () => {
    const [_, options] = mockWebUSB();
    cy.pytchResetDatabase(options);
    setupProject(["Without example code"])

    cy.contains("button", "Add script").click();
    cy.contains("button", "OK").click();

    cy.get("textarea").type("microbit.buttons");

    openDevicesPane();

    devicesHasAlert(IMPORT_BUT_NO_DEVICE_WARNING);
  });

  it("shows warning when pytch.microbit is used but no device is connected (per-method - script)", () => {
    const [_, options] = mockWebUSB();
    cy.pytchResetDatabase(options);
    setupProject(["Without example code"]);

    cy.contains("button", "Add script").click();
    cy.get("li.nav-item").contains("micro:bit").click();

    cy.get(".alert")
      .contains(NO_ACTIVE_HINT)
      .should("exist");

    cy.get("li.kind-microbit").first().click();
    cy.get("button").contains("OK").click();

    openDevicesPane();

    devicesHasAlert(IMPORT_BUT_NO_DEVICE_WARNING);
  });

  [
    ["unaliased", "import pytch.microbit"],
    ["aliased", "import pytch.microbit as microbit"],
  ].forEach(([suffix, statement]) => {
     it(`shows warning when pytch.microbit is used but no device is connected (flat - ${suffix})`, () => {
      const [_, options] = mockWebUSB();
      cy.pytchExactlyOneProject(options);

      cy.pytchSetCodeWithDeIndent(`
        import pytch
        ${statement}
      `);

      openDevicesPane();

      devicesHasAlert(IMPORT_BUT_NO_DEVICE_WARNING);
    });
  });
});

context("micro:bit hat blocks (per-method)", () => {
  ([
    ["button", "when a button is pressed"],
    ["gesture", "when up gesture is detected"],
    ["pin_high", "when pin 0 is high"],
    ["pin_low", "when pin 0 is low"],
    ["sound", "when sound level becomes loud"],
  ] as const).forEach(([kind, pytch]) => {
    it(`adds micro:bit hat block via modal (${kind})`, () => {
      const [_, options] = mockWebUSB();
      cy.pytchResetDatabase(options);
      setupProject(["Without example code"]);

      cy.contains("button", "Add script").click();
      cy.get("li.nav-item").contains("micro:bit").click();

      ScriptOps.selectHatBlock(`microbit:${kind}`)
      cy.get("button").contains("OK").click();

      assertHatBlockLabels([pytch]);
    });
  });

  [
    ["button", "when a button pressed", "when a button is pressed"],
    ["gesture", "when shake", "when shake gesture is detected"],
    ["tilt", "when tilted left", "when left gesture is detected"],
    ["pin_high", "when pin 0 connected", "when pin 0 is high"],
    ["pin_low", "when pin 0 disconnected", "when pin 0 is low"],
    ["sound", "when loud sound", "when sound level becomes loud"],
  ].forEach(([kind, scratch, pytch]) => {
    it(`drags micro:bit hat block from help (${kind})`, () => {
      const [_, options] = mockWebUSB();
      cy.pytchResetDatabase(options);
      setupProject(["Without example code", "Edit as sprites and scripts"]);

      cy.get(".HelpSidebar").as("help-sidebar").should("exist");
      cy.get("@help-sidebar").contains("summary", "micro:bit").click();
      cy.get(`[aria-label="Scratch: ${scratch}"]`).drag(".Junior-CodeEditor");
      assertHatBlockLabels([pytch])
    });
  });
});

context("micro:bit project templates", () => {
  it("creates project with micro:bit code (per-method)", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    usbDevice.responses = ["ok", "ok"]
    webusb.devices = [usbDevice];
    cy.pytchResetDatabase(options);
    setupProject(["With micro:bit code", "Edit as sprites and scripts"]);

    // Check the hat blocks have loaded
    selectSprite("Snake");
    assertHatBlockLabels([
      "when green flag clicked",
      "when a button is pressed",
      "when b button is pressed",
    ]);

    // Add prints so we can check if the event worked as expected
    cy.get("textarea").eq(1).focus();
    cy.pytchSendKeysToApp(`\nprint("moving left")`);
    cy.get("textarea").eq(2).focus();
    cy.pytchSendKeysToApp(`\nprint("moving right")`);

    // Check micro:bit is ready
    openDevicesPane();
    shouldHaveMicroBit(usbDevice);
    shouldHaveBadge(usbDevice, "Active");

    // Build the project successfully
    cy.pytchBuild();
    cy.pytchShouldHaveBuiltWithoutErrors();

    // Expect green flag hat block commands
    cy.should(() => {
      expect(usbDevice.messages.length).equals(4);
      expect(usbDevice.messages).includes("scroll|Hi there!|False|False\n");
      expect(usbDevice.messages).includes("play_music|BA_DING|False|False\n");
    });

    // Send the events
    cy.then(() => {
      usbDevice.sendEvent("button|a");
      usbDevice.sendEvent("button|b");
    });

    // Check for the print statements
    cy.pytchStdoutShouldEqual(deIndent(`
      moving left
      moving right
    `));
  });

  it("creates project with micro:bit code (flat)", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    usbDevice.responses = ["ok", "ok"]
    webusb.devices = [usbDevice];
    cy.pytchResetDatabase(options);
    setupProject(["With micro:bit code", "Edit as one big program"]);

    // Check the code has loaded
    cy.get(".ace-pytch").contains("pytch.microbit").should("exist");
    cy.pytchCodeTextShouldContain("pytch.microbit");

    // Add prints so we can check if the event worked as expected
    cy.pytchFocusEditor();
    cy.pytchSendKeysToApp("{upArrow}".repeat(5));
    cy.pytchSendKeysToApp(`{end}{enter}print("moving right")`);
    cy.pytchSendKeysToApp("{upArrow}".repeat(6));
    cy.pytchSendKeysToApp(`{end}{enter}print("moving left")`);

    // Check micro:bit is ready
    openDevicesPane();
    shouldHaveMicroBit(usbDevice);
    shouldHaveBadge(usbDevice, "Active");

    // Build the project successfully
    cy.pytchBuild();
    cy.pytchShouldHaveBuiltWithoutErrors();

    // Expect click handler commands
    cy.pytchClickStage(0, 0);
    cy.should(() => {
      expect(usbDevice.messages.length).equals(4);
      expect(usbDevice.messages).includes("scroll|Hello!|False|False\n");
      expect(usbDevice.messages).includes("play_music|BA_DING|False|False\n");
    });

    // Send the events
    cy.then(() => {
      usbDevice.sendEvent("button|a");
      usbDevice.sendEvent("button|b");
    });

    // Check for the print statements
    cy.pytchStdoutShouldEqual(deIndent(`
      moving left
      moving right
    `));
  });
});
