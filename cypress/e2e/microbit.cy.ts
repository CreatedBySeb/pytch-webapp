/// <reference types="cypress" />

import { ResetDatabaseOptions } from "../support/types";

const IMPORT_BUT_NO_DEVICE_WARNING = "You have imported the pytch.microbit module, but have no micro:bit device active";
const NO_ACTIVE_HINT = "There is no micro:bit device active"
const SERIAL_PAD = "0".repeat(36);

type EventHandler = (event: Event) => void;

class FakeUSBDevice {
  public _mock: boolean = true;
  public forgotten: boolean = false;
  public flashedBuffer?: BufferSource;
  public flashSucceeds: boolean = true;
  public messages: string[] = [];
  public responses: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public pytchDevice: any;  // See MockDevice in device-manager.ts
  public serialNumber: string;

  private webusb: FakeWebUSB;

  public get discriminator(): string {
    return this.serialNumber.slice(-8);
  }

  constructor(webusb: FakeWebUSB, serial: string) {
    this.webusb = webusb;
    this.serialNumber = serial;
  }

  public async flash(buffer: BufferSource): Promise<void> {
    this.flashedBuffer = buffer;

    // Wait one second to allow messages to show
    await new Promise((resolve) => this.webusb.window.setTimeout(resolve, 1000));

    if (!this.flashSucceeds) {
      throw new this.webusb.window.Error();
    }
  }

  public forget() {
    this.forgotten = true;
  }

  public async serialWrite(data: string) {
    this.messages.push(data);

    if (data.startsWith("hello")) {
      this.pytchDevice.serialHandler("ok|microbit|2.1.1|0.1\n");
      return;
    }

    const response = this.responses.shift();

    if (response) {
      this.pytchDevice.serialHandler(response + "\n");
    }
  }
}

class FakeWebUSB {
  public devices: FakeUSBDevice[] = [];
  public eventHandlers: Record<string, EventHandler[]> = {};
  public pendingPair: FakeUSBDevice[] = [];
  // This is only available once the test has begun
  declare window: Window & typeof globalThis;
  private increment: number = 0;

  public addEventListener(event: string, handler: EventHandler) {
    if (!Object.hasOwn(this.eventHandlers, event)) {
      this.eventHandlers[event] = [];
    }

    this.eventHandlers[event].push(handler);
  }

  public connect(device: FakeUSBDevice) {
    this.devices.push(device);

    const handlers = this.eventHandlers["connect"] ?? [];

    handlers.forEach((h) => {
      const event = new Event("connect");
      Object.assign(event, { device });
      h(event);
    });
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

    const handlers = this.eventHandlers["disconnect"] ?? [];

    handlers.forEach((h) => {
      const event = new Event("disconnect");
      Object.assign(event, { device });
      h(event);
    });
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

  public removeEventListener(event: string, handler: EventHandler) {
    const handlers = this.eventHandlers[event] || [];
    const filtered = handlers.filter((h) => h !== handler);

    if (handlers.length === filtered.length) {
      throw new Error(
        "FakeWebUSB: Tried to remove handler that was never added"
      );
    }

    this.eventHandlers[event] = filtered;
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

  it("shows message when unsupported", () => {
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
    const [_, options] = mockWebUSB();
    cy.pytchResetDatabase(options);
    setupProject(["With micro:bit code", "Edit as sprites and scripts"]);

    cy.contains("Snake").click();
    cy.get(".HatBlock").contains("when a button is pressed").should("exist");
  });

  it("creates project with micro:bit code (flat)", () => {
    const [_, options] = mockWebUSB();
    cy.pytchResetDatabase(options);
    setupProject(["With micro:bit code", "Edit as one big program"]);

    cy.get(".ace-pytch").contains("pytch.microbit").should("exist");
    cy.pytchCodeTextShouldContain("pytch.microbit");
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

  it("shows warning when pytch.microbit is used but no device is connected (per-method - code)", () => {
    const [_, options] = mockWebUSB();
    cy.pytchResetDatabase(options);
    setupProject(["Without example code"])

    cy.contains("Add script").click();
    cy.get("button").contains("OK").click();

    cy.get("textarea").type("microbit.buttons");

    openDevicesPane();

    devicesHasAlert(IMPORT_BUT_NO_DEVICE_WARNING);
  });

  it("shows warning when pytch.microbit is used but no device is connected (per-method - script)", () => {
    const [_, options] = mockWebUSB();
    cy.pytchResetDatabase(options);
    setupProject(["Without example code"]);

    cy.contains("Add script").click();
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

    devicesHasAlert(NO_ACTIVE_HINT);

    hasToast("Failed to retrieve HEX file for micro:bit");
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

  [
    ["0000", "V0.0"],
    ["9900", "V1.3"],
    ["9901", "V1.5"],
    ["9903", "V2.0"],
    ["9904", "V2.0"],
    ["9905", "V2.20"],
    ["9906", "V2.21"],
  ].forEach(([serial, revision]) => {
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
    });
  });
});
