import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { confirm } from "./confirm";

function capture() {
  const output = new PassThrough();
  let text = "";
  output.on("data", (chunk: Buffer) => (text += chunk.toString()));
  return { output, text: () => text };
}

describe("confirm", () => {
  it("--yes confirme sans poser de question", async () => {
    const out = capture();
    await expect(confirm({ yes: true, output: out.output, interactive: false })).resolves.toBe(true);
    expect(out.text()).toContain("--yes");
  });

  it("refuse sans terminal interactif et sans --yes", async () => {
    const out = capture();
    await expect(confirm({ yes: false, output: out.output, interactive: false })).resolves.toBe(false);
    expect(out.text()).toContain("relancer avec --yes");
  });

  it.each([
    ["oui", true],
    ["o", true],
    ["Yes", true],
    ["non", false],
    ["", false],
    ["peut-être", false],
  ])("réponse « %s » → %s", async (answer, expected) => {
    const input = new PassThrough();
    const out = capture();
    const pending = confirm({ yes: false, input, output: out.output, interactive: true });
    input.write(`${answer}\n`);
    await expect(pending).resolves.toBe(expected);
  });
});
