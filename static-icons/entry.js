(() => {
  const form = document.getElementById("entry-form");
  const input = form.elements.activity;
  const key = form.elements.submission;
  const button = form.querySelector("button");
  const status = document.getElementById("entry-status");
  const storageKey = "long-game:entry:v1";
  let busy = false;

  function clear() {
    try { sessionStorage.removeItem(storageKey); } catch {}
  }
  function save() {
    if (!input.value) return clear();
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({text:input.value, key:key.value}));
    } catch {
      status.textContent = "Draft storage unavailable. Keep this page open until saved.";
    }
  }
  function restore() {
    try {
      const draft = JSON.parse(sessionStorage.getItem(storageKey));
      if (!draft?.key || typeof draft.text !== "string") return;
      input.value = draft.text;
      key.value = draft.key;
      status.textContent = "Draft restored in this tab.";
    } catch {}
  }
  function processing(on) {
    busy = on;
    input.readOnly = on;
    button.disabled = on;
    button.textContent = on ? "Recording…" : "Submit Activity";
    form.setAttribute("aria-busy", String(on));
  }
  restore();
  input.addEventListener("input", () => {
    input.setCustomValidity("");
    status.textContent = "";
    save();
  });
  document.querySelector(".sign-out")?.addEventListener("submit", clear);
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    processing(false);
    input.value = "";
    key.value = crypto.randomUUID();
    status.textContent = "";
    restore();
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    if (!input.value.trim()) {
      input.setCustomValidity("Write something first.");
      input.reportValidity();
      return;
    }
    processing(true);
    save();
    status.textContent = "Waiting for confirmation…";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch(form.action, {
        method:"POST", body:new FormData(form), headers:{Accept:"application/json"},
        redirect:"error", signal:controller.signal
      });
      if (response.status === 401) {
        status.textContent = "Session expired. Sign in again from Home in this tab, then retry.";
        return;
      }
      if (response.status === 400) {
        status.textContent = "Check that your entry fits the 10,000 character limit before retrying.";
        return;
      }
      if (response.status === 409) {
        key.value = crypto.randomUUID();
        save();
        status.textContent = "The earlier version was saved. Check your Journal. Submitting again will add a separate entry.";
        return;
      }
      if (!response.ok) throw Error();
      const {location} = await response.json();
      if (!/^\/\?submitted=(1|pending|interpreted)&entry=\d+$/.test(location)) throw Error();
      window.location.replace(location);
      clear();
      input.value = "";
      key.value = crypto.randomUUID();
      status.textContent = "Saved in your Journal.";
    } catch {
      status.textContent = "Couldn’t confirm the save. Your words are still here. Retry this entry when connected.";
    } finally {
      clearTimeout(timeout);
      processing(false);
    }
  });
})();
