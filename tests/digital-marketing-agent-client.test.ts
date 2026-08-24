import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import {
  DigitalMarketingAgentClient,
  loadDigitalMarketingAgentConfiguration,
} from "../apps/api/src/agent-integrations/digital-marketing.client.js";

const servers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve) => server.close(() => resolve())),
      ),
  );
});

describe("digital-marketing agent client", () => {
  it("consumes updates, the predefined task catalog, and dispatches a selected task", async () => {
    const token = "integration-token-with-at-least-32-characters";
    const requests: Array<{
      url: string;
      authorization?: string;
      body: string;
    }> = [];
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        requests.push({
          url: request.url ?? "",
          ...(request.headers.authorization
            ? { authorization: request.headers.authorization }
            : {}),
          body: Buffer.concat(chunks).toString("utf8"),
        });
        response.setHeader("content-type", "application/json");
        if (request.url?.startsWith("/workforce/v1/updates"))
          response.end(
            JSON.stringify({
              items: [
                {
                  id: "run:1",
                  type: "agent.research",
                  status: "COMPLETED",
                  summary: "Research completed",
                  occurredAt: "2026-08-17T10:00:00.000Z",
                },
              ],
            }),
          );
        else if (request.method === "GET")
          response.end(
            JSON.stringify({
              tasks: [
                {
                  id: "daily-research",
                  label: "Daily research",
                  description: "Research",
                  acceptsReference: false,
                },
              ],
            }),
          );
        else
          response.end(
            JSON.stringify({
              accepted: true,
              task: { id: "daily-research", label: "Daily research" },
              workflowId: "workforce-daily-research-1",
            }),
          );
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address() as { port: number };
    const configuration = loadDigitalMarketingAgentConfiguration({
      NODE_ENV: "test",
      DIGITAL_MARKETING_AGENT_URL: `http://127.0.0.1:${address.port}`,
      DIGITAL_MARKETING_AGENT_TOKEN: token,
    });
    const client = new DigitalMarketingAgentClient(configuration);

    await expect(client.updates()).resolves.toMatchObject([{ id: "run:1" }]);
    await expect(client.tasks()).resolves.toMatchObject([
      { id: "daily-research" },
    ]);
    await expect(
      client.dispatch({ taskId: "daily-research", idempotencyKey: "test-1" }),
    ).resolves.toMatchObject({
      accepted: true,
      workflowId: "workforce-daily-research-1",
    });
    expect(requests).toHaveLength(3);
    expect(
      requests.every(
        ({ authorization }) => authorization === `Bearer ${token}`,
      ),
    ).toBe(true);
    expect(requests[2]?.body).toContain('"taskId":"daily-research"');
  });
});
