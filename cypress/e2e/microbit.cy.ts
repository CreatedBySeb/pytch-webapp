/// <reference types="cypress" />

import { ResetDatabaseOptions } from "../support/types";

const IMPORT_BUT_NO_DEVICE_WARNING = "You have imported the pytch.microbit module, but have no micro:bit device active";

type EventHandler = (event: Event) => void;

class FakeWebUSB {
  public eventHandlers: Record<string, EventHandler[]> = {};
  // This is only available once the test has begun
  declare window: Window & typeof globalThis;

  public addEventListener(event: string, handler: EventHandler) {
    if (!Object.hasOwn(this.eventHandlers, event)) {
      this.eventHandlers[event] = [];
    }

    this.eventHandlers[event].push(handler);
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
    return Promise.resolve([]);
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

    cy.get(".nav-link").contains("Devices").as("devices-button").click();
    cy.get("@devices-button").should("have.class", "active");

    cy.get(".DevicesPane")
      .contains("Unfortunately, devices are not supported in your browser");
  });

  it("shows hint when no device is connected", () => {
    const [_, options] = mockWebUSB();
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    cy.get(".DevicesPane .alert")
      .contains("There is no micro:bit device active");
  });

  it("creates project with micro:bit code (per-method)", () => {
    const [_, options] = mockWebUSB();
    cy.pytchResetDatabase(options);
    setupProject(["With micro:bit code", "Edit as sprites and scripts"]);

    cy.contains("Snake").click();
    cy.get(".HatBlock").contains("when a button is pressed");
  });

  it("creates project with micro:bit code (flat)", () => {
    const [_, options] = mockWebUSB();
    cy.pytchResetDatabase(options);
    setupProject(["With micro:bit code", "Edit as one big program"]);

    cy.get(".ace-pytch").contains("pytch.microbit");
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

      cy.get(".HelpSidebar").as("help-sidebar");
      cy.get("@help-sidebar").contains("summary", "micro:bit").click();
      cy.get(`[aria-label="Scratch: ${scratch}"]`).drag(".Junior-CodeEditor");
      cy.get(".HatBlock").contains(pytch);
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

    cy.get(".DevicesPane .alert")
      .contains(IMPORT_BUT_NO_DEVICE_WARNING);
  });

  it("shows warning when pytch.microbit is used but no device is connected (per-method - script)", () => {
    const [_, options] = mockWebUSB();
    cy.pytchResetDatabase(options);
    setupProject(["Without example code"]);

    cy.contains("Add script").click();
    cy.get("li.nav-item").contains("micro:bit").click();

    cy.get(".alert")
      .contains("There is no micro:bit device connected. micro:bit events will not fire");

    cy.get("li.kind-microbit").first().click();
    cy.get("button").contains("OK").click();

    openDevicesPane();

    cy.get(".DevicesPane .alert")
      .contains(IMPORT_BUT_NO_DEVICE_WARNING);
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

      cy.get(".DevicesPane .alert")
        .contains(IMPORT_BUT_NO_DEVICE_WARNING);
    });
  });

  it("pair fails gracefully when no device is selected", () => {
    const [_, options] = mockWebUSB();
    cy.pytchExactlyOneProject(options);

    openDevicesPane();

    cy.get(".DevicesPane .alert")
      .contains("There is no micro:bit device active");

    cy.get(".DevicesPane .add-device").click();

    cy.get(".DevicesPane .alert")
      .contains("There is no micro:bit device active");
  });
});
