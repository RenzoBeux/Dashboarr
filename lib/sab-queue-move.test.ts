jest.mock("@/lib/http-client", () => ({ serviceRequest: jest.fn() }));

import { serviceRequest } from "@/lib/http-client";
import { sabQueueMoveTarget } from "@/lib/sab-queue-move";
import { moveSabSlot } from "@/services/sabnzbd-api";

const request = serviceRequest as jest.Mock;

describe("sabQueueMoveTarget", () => {
  it("maps each move to an index", () => {
    expect(sabQueueMoveTarget("top", 5, 10)).toBe(0);
    expect(sabQueueMoveTarget("up", 5, 10)).toBe(4);
    expect(sabQueueMoveTarget("down", 5, 10)).toBe(6);
    expect(sabQueueMoveTarget("bottom", 5, 10)).toBe(9);
  });

  it("is null when the job is already there", () => {
    expect(sabQueueMoveTarget("top", 0, 10)).toBeNull();
    expect(sabQueueMoveTarget("up", 0, 10)).toBeNull();
    expect(sabQueueMoveTarget("down", 9, 10)).toBeNull();
    expect(sabQueueMoveTarget("bottom", 9, 10)).toBeNull();
    expect(sabQueueMoveTarget("down", 0, 1)).toBeNull();
  });
});

describe("moveSabSlot", () => {
  beforeEach(() => request.mockReset());

  it("sends mode=switch with the target index and returns SAB's answer", async () => {
    request.mockResolvedValueOnce({ result: { position: 0, priority: 1 } });
    await expect(moveSabSlot("job5", 0)).resolves.toEqual({ position: 0, priority: 1 });
    expect(request.mock.calls[0][2].params).toEqual({
      mode: "switch",
      value: "job5",
      value2: 0,
    });
  });

  it("reads a missing result as nothing moved", async () => {
    request.mockResolvedValueOnce({ status: true });
    await expect(moveSabSlot("job5", 0)).resolves.toEqual({ position: -1, priority: 0 });
  });
});
