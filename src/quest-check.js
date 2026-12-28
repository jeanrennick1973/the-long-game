import { interpretWithObjectives } from "./ai.js";
import { objectives } from "./quest-objectives.js";

// Private rehearsal. Only fixed examples and an API key, no DB binding.
const offered = "2027-02-02";
const examples = [
  ["I spent this afternoon exploring the wooded trails in Gatineau Park.", true],
  ["Tomorrow I plan to walk the boardwalk at Mer Bleue. I stayed home today.", false]
];

export async function questCheck(method, key, page) {
  const intro = `<section class="card"><h2>Frozen Marsh Safari</h2>
    <p>Walk the boardwalk at Mer Bleue.</p>
    <p><em>Optional</em> · Look for tracks in the snow.</p>
    <p>What counts · ${objectives.Explore.nature}</p></section>
    <p>Practice only. Nothing is saved.</p>`;
  const form = `<form method="post" action="/profile/quest-check">
    <button type="submit">Run both examples</button></form>`;
  if (method === "GET") return page(intro + examples.map(([input])=>`<p>“${input}”</p>`).join("") +
    "<p>Uses two Gemini requests with the sample text above.</p>" + form);
  if (!key) return page(intro+"<p>Gemini is unavailable.</p>",503);
  const checks = await Promise.all(examples.map(async ([input, expected])=>{
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),25000);
    try {
      const {activities} = await interpretWithObjectives(input,key,controller.signal,
        "2027-02-10",[{offered,objective:objectives.Explore.nature}]);
      const matched = activities.some(item=>item.questOffers?.includes(offered));
      return `<p>“${input}”</p><p><strong>${matched===expected?"Pass":"Unexpected result"}</strong> · ${matched?"Quest recognized":"No credit"}</p>`;
    } catch {
      return `<p>“${input}”</p><p>Inconclusive · Gemini check failed.</p>`;
    } finally {
      clearTimeout(timer);
    }
  }));
  return page(intro+checks.join("")+'<a class="button secondary" href="/profile/quest-check">Back to examples</a>');
}
