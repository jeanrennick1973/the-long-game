const endpoint = "https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token";

export async function checkGarmin(method, secret, page) {
  const show = message => page(`<section class="card"><h2>Garmin Connect</h2>
    <p>${message}</p><p>No workouts are imported by this check.</p>
    <form method="post" action="/profile/garmin">
      <button type="submit">Test connection</button>
    </form></section>`);
  if (!secret?.trim()) return show("Add GARMIN_API_KEY as a Worker secret first.");
  if (method !== "POST") return show("Ready to check your personal API key.");
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),12000);
  try {
    const response = await fetch(endpoint,{
      method:"POST", redirect:"error", signal:controller.signal,
      headers:{Authorization:"ApiKey "+secret.trim(),Accept:"application/json"}
    });
    if (!response.ok) return show("Garmin returned HTTP "+response.status+". Connection unconfirmed.");
    const data = await response.json();
    const token = data?.access_token ?? data?.accessToken;
    return show(typeof token==="string" && token.trim()
      ? "Connection verified. Garmin issued an access token."
      : "Garmin responded but the access token format was unexpected.");
  } catch {
    return show("Could not verify the Garmin connection. Try again later.");
  } finally {
    clearTimeout(timer);
  }
}
