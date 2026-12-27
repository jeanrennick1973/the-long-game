import test from "node:test";
import assert from "node:assert/strict";
import { renderReceipt } from "../src/reward-notice.js";

const receipt = {
  ordinary: [{ attribute: "Vitality", xp: 10, units: 0 }],
  bonuses: [],
  advancements: [{
    attribute: "Vitality", from: { rank: "Bronze", level: 9 },
    to: { rank: "Silver", level: 0 }
  }],
  promotion: "Silver"
};

test("combined promotions share one stable line that varies across entries", () => {
  const html = renderReceipt(receipt, "41");
  assert.equal(html, renderReceipt(receipt, 41));
  assert.match(html, /Vitality · Silver 0/);
  assert.match(html, /Character rank up/);
  assert.equal(html.match(/award-line/g).length, 1);
  assert.equal(new Set(Array.from({ length: 100 }, (_, i) => renderReceipt(receipt, i))).size, 5);
});

test("only character promotions get a shield and ordinary gains stay quiet", () => {
  const single = { ...receipt, promotion: null };
  assert.doesNotMatch(renderReceipt(single), /<svg/);
  assert.match(renderReceipt(single), /award-line/);
  assert.doesNotMatch(renderReceipt({ ...single, advancements: [] }), /award-line/);
});
