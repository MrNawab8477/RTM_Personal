import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ElectricityForm } from "./electricity-form";

const action = async () => {};

it("lets the first bill receive both readings manually", () => {
  const html = renderToStaticMarkup(<ElectricityForm invoiceId="first" previousReading={null} currentReading={null} currency="INR" action={action} />);
  expect(html.match(/<input[^>]*type="number"[^>]*>/g)).toHaveLength(2);
  expect(html.match(/<input[^>]*type="number"[^>]*disabled/g)).toBeNull();
});

it("disables a carried-forward zero previous reading but submits it with the next bill", () => {
  const html = renderToStaticMarkup(<ElectricityForm invoiceId="next" previousReading={0} currentReading={null} currency="INR" action={action} />);
  expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="previousReading"[^>]*value="0"/);
  expect(html).toMatch(/<input(?=[^>]*type="number")(?=[^>]*name="previousReading")[^>]*disabled=""/);
  expect(html).not.toMatch(/<input(?=[^>]*name="currentReading")[^>]*disabled/);
});

it("keeps the original previous reading locked but enables corrections to a billed current reading", () => {
  const html = renderToStaticMarkup(<ElectricityForm invoiceId="billed" previousReading={100} currentReading={125} currency="INR" action={action} />);
  expect(html.match(/<input[^>]*type="number"[^>]*disabled=""/g)).toHaveLength(1);
  expect(html).toMatch(/<input(?=[^>]*type="hidden")(?=[^>]*name="previousReading")[^>]*value="100"/);
  expect(html).not.toMatch(/<input(?=[^>]*name="currentReading")[^>]*disabled/);
  expect(html).toContain('class="button primary">Update electricity bill</button>');
  expect(html).toContain("The original previous reading is locked.");
});
