import assert from "node:assert/strict";
import test from "node:test";

import { sendChatMessage } from "../src/lib/api.ts";

test("chat requests omit page history even when a caller supplies visible messages", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return Response.json({ reply: "Mango" });
  });

  const visible = [{ role: "assistant", content: "Redstein AI is ready. Ask me something." }];
  const reply = await sendChatMessage("What is our code?", visible);
  assert.equal(reply, "Mango");
  visible.push(
    { role: "user", content: "What is our code?" },
    { role: "assistant", content: reply },
    { role: "assistant", content: "Could not reach the Redstein API." },
  );
  await sendChatMessage("Repeat it", visible);

  assert.deepEqual(requests, [
    { message: "What is our code?" },
    { message: "Repeat it" },
  ]);
});

test("unavailable local inference fails without displaying a server error as a reply", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ detail: "private" }, { status: 503 }));
  await assert.rejects(sendChatMessage("Try again"), /Local chat is unavailable/);
});
