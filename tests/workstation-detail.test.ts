import { workstationChannel } from "../apps/api/src/worker-detail/worker-detail.service.js";
import { describe, expect, it } from "vitest";

describe("workstationChannel", () => {
  it("classifies audited tool activity by its registered tool name", () => {
    expect(workstationChannel("browser.navigate")).toBe("browser");
    expect(workstationChannel("shell.execute")).toBe("terminal");
    expect(workstationChannel("terminal.read")).toBe("terminal");
    expect(workstationChannel("media.transcode")).toBe("application");
  });
});
