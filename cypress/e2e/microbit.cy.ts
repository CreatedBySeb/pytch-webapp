/// <reference types="cypress" />

import { deIndent } from "../common/utils";
import { ResetDatabaseOptions } from "../support/types";

const BAUD_RATE = 115200;
// Handshake retries 8 times, 2000ms apart, so 20,000ms should be comfortable
const HANDSHAKE_TEST_TIMEOUT = 20_000;
const IMPORT_BUT_NO_DEVICE_WARNING = "You have imported the pytch.microbit module, but have no micro:bit device active";
const NO_ACTIVE_HINT = "There is no micro:bit device active"
const SERIAL_PAD = "0".repeat(36);
const UNKNOWN_DEVICE_ERROR = "appears to be having a problem";

class FakeUSBDevice extends EventTarget {
  public _mock: boolean = true;
  public baudRate?: number;
  public connectError?: string;
  public forgotten: boolean = false;
  public flashedBuffer?: BufferSource;
  public flashSucceeds: boolean = true;
  public handshakeSucceeds: boolean = true;
  public messages: string[] = [];
  public resetCount: number = 0;
  public resetSucceeds: boolean = true;
  public responses: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public pytchDevice: any;  // See MockDevice in device-manager.ts
  public serialNumber: string;
  public setBaudRateSucceeds: boolean = true;

  private webusb: FakeWebUSB;

  public get discriminator(): string {
    return this.serialNumber.slice(-8);
  }

  constructor(webusb: FakeWebUSB, serial: string) {
    super();
    this.webusb = webusb;
    this.serialNumber = serial;
  }

  public async connect() {
    // Wait one second to allow messages to show
    this.sleep(1000);

    if (this.connectError) {
      throw this.webusb.fakeError(this.connectError + " (Mocked)");
    }
  }

  public async flash(buffer: BufferSource): Promise<void> {
    this.flashedBuffer = buffer;

    // Wait one second to allow messages to show
    this.sleep(1000);

    if (!this.flashSucceeds) {
      throw this.webusb.fakeError("Mock flash failure");
    }
  }

  public forget() {
    this.forgotten = true;
  }

  public async reset() {
    this.resetCount += 1;

    if (!this.resetSucceeds) {
      throw this.webusb.fakeError("Mock reset failure");
    }

    return true;
  }

  public async sendEvent(data: string) {
    this.pytchDevice.serialHandler(data + "\n");
  }

  public async serialWrite(data: string) {
    this.messages.push(data);

    if (data.startsWith("hello")) {
      if (!this.handshakeSucceeds) return;

      this.pytchDevice.serialHandler("ok|microbit|2.1.1|0.1\n");
      return;
    }

    const response = this.responses.shift();

    if (response) {
      this.pytchDevice.serialHandler(response + "\n");
    }
  }

  public async setBaudRate(rate: number) {
    if (!this.setBaudRateSucceeds) {
      throw this.webusb.fakeError("Mock set baud rate failure");
    }

    this.baudRate = rate;
  }

  private async sleep(timeout: number) {
    await new Promise((resolve) => {
      this.webusb.window.setTimeout(resolve, timeout);
    });
  }
}

class FakeWebUSB extends EventTarget {
  public devices: FakeUSBDevice[] = [];
  public pendingPair: FakeUSBDevice[] = [];
  // This is only available once the test has begun
  declare window: Window & typeof globalThis;
  private increment: number = 0;

  public connect(device: FakeUSBDevice) {
    this.devices.push(device);

    const event = new Event("connect");
    Object.assign(event, { device });
    this.dispatchEvent(event);
  }

  public createDevice(revision: string = "9906"): FakeUSBDevice {
    this.increment += 1;
    return new FakeUSBDevice(
      this,
      [revision, SERIAL_PAD, this.increment.toString(16).padStart(8, "0")]
        .join("")
    );
  }

  public disconnect(device: FakeUSBDevice) {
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

  public getDevices() {
    return Promise.resolve(this.devices);
  }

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

context("micro:bit functionality", () => {
  const mockWebUSB = () => {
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
  };

  const setupProject = (buttons: string[] = []) => {
    cy.contains("My projects").click();
    cy.contains("Create new").click();
    buttons.forEach((button) => cy.get("button").contains(button).click());
    cy.contains("Create project").click();

    cy.get(".ReadOnlyOverlay").should("not.exist");
    cy.get("div.modal.show").should("not.exist");
  };

  const openDevicesPane = () => {
    cy.get(".nav-link")
      .contains("button", "Devices")  // Ensure we get the button, not the span
      .as("devices-button")
      .click();

    cy.get("@devices-button")
      .should("have.class", "active");
  };

  const devicesHasAlert = (contents: string) => {
    cy.get(".DevicesPane .alert").contains(contents).should("exist");
  };

  const hasToast = (contents: string) => {
    cy.get(".toast")
      .contains(contents)
      .should("exist");
  };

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
      .contains("Unfortunately, devices are not supported in your browser");
  });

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

  it("creates project with micro:bit code (per-method)", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    usbDevice.responses = ["ok", "ok"]
    webusb.devices = [usbDevice];
    cy.pytchResetDatabase(options);
    setupProject(["With micro:bit code", "Edit as sprites and scripts"]);

    // Check the hat blocks have loaded
    cy.contains("Snake").click();
    cy.get(".HatBlock.kind-microbit").should("have.length", 2);

    // Add prints so we can check if the event worked as expected
    cy.get("textarea").eq(1).focus();
    cy.pytchSendKeysToApp(`\nprint("moving left")`);
    cy.get("textarea").eq(2).focus();
    cy.pytchSendKeysToApp(`\nprint("moving right")`);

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

    cy.pytchBuild();
    cy.pytchShouldHaveBuiltWithoutErrors();

    // Expect green flag hat block commands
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

  [
    ["button", "when a button pressed", "when a button is pressed"],
    ["gesture", "when shake", "when shake gesture is detected"],
    ["tilt", "when tilted left", "when left gesture is detected"],
    ["pin high", "when pin 0 connected", "when pin 0 is high"],
    ["pin low", "when pin 0 disconnected", "when pin 0 is low"],
    ["sound", "when loud sound", "when sound level becomes loud"],
  ].forEach(([suffix, scratch, pytch]) => {
    it(`drags micro:bit hat block in per-method (${suffix})`, () => {
      const [_, options] = mockWebUSB();
      cy.pytchResetDatabase(options);
      setupProject(["Without example code", "Edit as sprites and scripts"]);

      cy.get(".HelpSidebar").as("help-sidebar").should("exist");
      cy.get("@help-sidebar").contains("summary", "micro:bit").click();
      cy.get(`[aria-label="Scratch: ${scratch}"]`).drag(".Junior-CodeEditor");
      cy.get(".HatBlock").contains(pytch).should("exist");
    });
  });

  [
    ["button", "when a button is pressed"],
    ["gesture", "when up gesture is detected"],
    ["pin high", "when pin 0 is high"],
    ["pin low", "when pin 0 is low"],
    ["sound", "when sound level becomes loud"],
  ].forEach(([suffix, pytch], idx) => {
    it(`adds micro:bit hat block via modal in per-method (${suffix})`, () => {
      const [_, options] = mockWebUSB();
      cy.pytchResetDatabase(options);
      setupProject(["Without example code"]);

      cy.contains("button", "Add script").click();
      cy.get("li.nav-item").contains("micro:bit").click();

      cy.get("li.kind-microbit").eq(idx).click();
      cy.get("button").contains("OK").click();

      cy.get(".HatBlock").contains(pytch).should("exist");
    });
  });

  it("shows warning when pytch.microbit is used but no device is connected (per-method - code)", () => {
    const [_, options] = mockWebUSB();
    cy.pytchResetDatabase(options);
    setupProject(["Without example code"])

    cy.contains("button", "Add script").click();
    cy.get("button").contains("OK").click();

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

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry")
      .contains(`(${usbDevice.discriminator})`)
      .should("exist");

    cy
      .get("@microbit-entry")
      .contains(".badge", "Active")
      .should("exist");

    cy.should(() => expect(usbDevice.baudRate).equals(BAUD_RATE));
    cy.should(() => expect(usbDevice.resetCount).greaterThan(0));
  });

  it("connects automatically to a paired device on load", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry")
      .contains(`(${usbDevice.discriminator})`)
      .should("exist");

    cy.get("@microbit-entry")
      .contains(".badge", "Active")
      .should("exist");

    cy.should(() => expect(usbDevice.baudRate).equals(BAUD_RATE));
    cy.should(() => expect(usbDevice.resetCount).greaterThan(0));
  });

  it("connects automatically to a paired device when attached", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    devicesHasAlert(NO_ACTIVE_HINT);

    cy.then(() => webusb.connect(usbDevice));

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry")
      .contains(`(${usbDevice.discriminator})`)
      .should("exist");

    cy.get("@microbit-entry")
      .contains(".badge", "Active")
      .should("exist");

    cy.should(() => expect(usbDevice.baudRate).equals(BAUD_RATE));
    cy.should(() => expect(usbDevice.resetCount).greaterThan(0));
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

      cy.get(".DevicesPane li")
        .contains("micro:bit")
        .as("microbit-entry")
        .should("exist");

      cy.get("@microbit-entry")
        .contains(`(${usbDevice.discriminator})`)
        .should("exist");

      cy.get("@microbit-entry")
        .contains(".badge", "Error")
        .should("exist");

      devicesHasAlert(
        `A micro:bit device (${usbDevice.discriminator}) ${alert}`,
      );

      cy.should(() => expect(usbDevice.baudRate).equals(undefined));
      cy.should(() => expect(usbDevice.resetCount).equals(0));
    });
  });

  it("displays error when setting baud rate fails", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    usbDevice.setBaudRateSucceeds = false;
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry")
      .contains(`(${usbDevice.discriminator})`)
      .should("exist");

    cy.get("@microbit-entry")
      .contains(".badge", "Error")
      .should("exist");

    devicesHasAlert(
      `A micro:bit device (${usbDevice.discriminator}) ${UNKNOWN_DEVICE_ERROR}`,
    );

    cy.should(() => expect(usbDevice.baudRate).equals(undefined));
    cy.should(() => expect(usbDevice.resetCount).equals(0));
  });

  it("displays error when resetting fails", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    usbDevice.resetSucceeds = false;
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry")
      .contains(`(${usbDevice.discriminator})`)
      .should("exist");

    cy.get("@microbit-entry")
      .contains(".badge", "Error")
      .should("exist");

    devicesHasAlert(
      `A micro:bit device (${usbDevice.discriminator}) ${UNKNOWN_DEVICE_ERROR}`,
    );

    cy.should(() => expect(usbDevice.baudRate).equals(BAUD_RATE));
    cy.should(() => expect(usbDevice.resetCount).equals(1));
  });

  it("displays error when handshake fails", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    usbDevice.handshakeSucceeds = false;
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry")
      .contains(`(${usbDevice.discriminator})`)
      .should("exist");

    cy.get("@microbit-entry")
      .contains(".badge", "Error", { timeout: HANDSHAKE_TEST_TIMEOUT })
      .should("exist");

    devicesHasAlert(
      `A micro:bit device (${usbDevice.discriminator}) is not responding`,
    );

    cy.should(() => expect(usbDevice.baudRate).equals(BAUD_RATE));
    cy.should(() => expect(usbDevice.resetCount).equals(1));
  });

  it("disconnects a paired device", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry").contains("Disconnect").click();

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

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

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

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry").contains("Forget").click();

    cy.get(".DevicesPane li").should("not.exist");
    cy.should(() => {
      expect(usbDevice.forgotten).equals(true);
    });
  });

  it("flashes a device", () => {
    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry").contains("Flash").click();

    devicesHasAlert(NO_ACTIVE_HINT);

    cy.get("@microbit-entry").contains(".badge", "Active").should("exist");

    cy.should(() => {
      expect(usbDevice.flashedBuffer).not.equals(undefined);
    });
  });

  it("handles fetch failure during flash", () => {
    cy.intercept("GET", "*.hex", {
      statusCode: 404,
    });

    const [webusb, options] = mockWebUSB();
    const usbDevice = webusb.createDevice();
    webusb.devices = [usbDevice];
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry").contains("Flash").click();

    hasToast("Failed to retrieve HEX file for micro:bit");
    devicesHasAlert(NO_ACTIVE_HINT);

    cy.get("@microbit-entry").contains(".badge", "Ready").should("exist");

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

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry").contains("Flash").click();

    devicesHasAlert(NO_ACTIVE_HINT);

    cy.get("@microbit-entry").contains("Error").should("exist");

    devicesHasAlert(`A micro:bit device (${usbDevice.discriminator}) appears to be having a problem`);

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

    cy.get(".DevicesPane li")
      .contains("micro:bit")
      .as("microbit-entry")
      .should("exist");

    cy.get("@microbit-entry")
      .contains(".badge", "Active")
      .should("exist");

    cy.then(() => usbDevice.handshakeSucceeds = false);

    cy.get("@microbit-entry").contains("Flash").click();

    devicesHasAlert(NO_ACTIVE_HINT);

    cy.get("@microbit-entry")
      .contains("Error", { timeout: HANDSHAKE_TEST_TIMEOUT })
      .should("exist");

    devicesHasAlert(`A micro:bit device (${usbDevice.discriminator}) is not responding`);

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

      cy.get(".DevicesPane li")
        .contains("micro:bit")
        .as("microbit-entry")
        .should("exist");

      cy.get("@microbit-entry")
        .contains(`(${usbDevice.discriminator})`)
        .should("exist");

      cy.get("@microbit-entry")
        .contains(revision)
        .should("exist");

      if (supported) {
        cy.get("@microbit-entry")
          .contains("Unsupported")
          .should("not.exist");

        cy.get("@microbit-entry")
          .contains(".badge", "Active")
          .should("exist");
      } else {
        cy.get("@microbit-entry")
          .contains("Unsupported")
          .should("exist");

        devicesHasAlert("The attached micro:bit is not supported by Pytch");
      }
    });
  });
});
