const endpoint = "https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token";

export async function checkGarmin(method, secret, page) {
  const show = message => page(`<section class="card"><h2>Garmin Connect</h2>
    <p>${message}</p><p>No workouts are imported by this check.</p>
    <form method="post" action="/profile/garmin">
      <button type="submit">Test connection</button>
    </form></section>`);
  if (!secret?.trim()) return show("Add GARMIN_API_KEY as a Worker secret first.");
  if (method !== "POST") return show("Ready to check your personal API key.");
  const key = secret.trim().replace(/^ApiKey +/i,"");
  if (/[^!-~]/.test(key)) return show("The saved key contains spaces, line breaks or non-standard characters. Check the copied value.");
  let stage = "contacting Garmin";
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),12000);
  try {
    const response = await fetch(endpoint,{
      method:"POST", redirect:"manual", signal:controller.signal,
      headers:{Authorization:"ApiKey "+key}
    });
    if (response.status >= 300 && response.status < 400)
      return show("Garmin redirected the request (HTTP "+response.status+"). The key was not forwarded.");
    if (!response.ok) return show("Garmin returned HTTP "+response.status+". Connection unconfirmed.");
    stage = "reading Garmin’s response";
    const body = (await response.text()).trim();
    if (!body) return show("Garmin returned an empty response (HTTP "+response.status+").");
    if (body.startsWith("<")) return show("Garmin returned a web page instead of a token (HTTP "+response.status+").");
    let data;
    try { data = JSON.parse(body); }
    catch {
      // Only accept a bare credential with a compact JWT shape.
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(body))
        return show("Garmin returned unrecognized text (HTTP "+response.status+").");
      data = body;
    }
    const token = typeof data==="string" ? data : data?.access_token ?? data?.accessToken;
    return show(typeof token==="string" && token.trim() && (typeof data!=="string" || /^[a-zA-Z0-9._~+/-]{24,}=*$/.test(token))
      ? (typeof data==="string" ? "Garmin returned a token-like string. Workout access still needs verification." : "Connection verified. Garmin issued an access token.")
      : "Garmin responded but the access token format was unexpected.");
  } catch {
    return show(controller.signal.aborted
      ? "Timed out after 12 seconds while "+stage+"."
      : "Network request failed while "+stage+".");
  } finally {
    clearTimeout(timer);
  }
}
