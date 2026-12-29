(() => {
  const form = document.getElementById("entry-form");
  const input = form.elements.activity;
  const key = form.elements.submission;
  const button = form.querySelector("button");
  const status = document.getElementById("entry-status");
  const storageKey = "long-game:entry:v1";
  let busy = false;
  const panel = form.querySelector?.("#workouts");
  let choices = [];
  let draftChoices = {};
  const picked = ()=>choices.some(box=>box.checked);
  function buttonText() {
    return choices.length && !picked() && !input.value.trim() ? "Skip workouts" : "Submit Activity";
  }
  function updateChoices() {
    input.required=!choices.length;
    if (!busy) button.textContent=buttonText();
    input.setCustomValidity("");
    input.placeholder=picked() ? "How did it feel? What else did you do?" : "What did you do today?";
  }
  async function loadWorkouts() {
    if (!panel?.replaceChildren) return;
    panel.replaceChildren();
    choices=[];
    updateChoices();
    try {
      const response=await fetch("/workouts",{method:"POST",redirect:"error"});
      if (!response.ok) throw Error();
      const {items,synced}=await response.json();
      if (busy) return;
      if (items.length) {
        const title=document.createElement("strong");
        title.textContent="Today on Garmin";
        panel.append(title);
      }
      for (const item of items) {
        const label=document.createElement("label");
        const seen=document.createElement("input");
        seen.type="hidden"; seen.name="seen"; seen.value=item.id;
        const box=document.createElement("input");
        box.type="checkbox"; box.name="workout"; box.value=item.id;
        box.checked=draftChoices[item.id] ?? !item.review;
        box.addEventListener("change",()=>{updateChoices();save();});
        choices.push(box);
        label.append(box,[item.time,item.label,item.review?"Possible duplicate":""].filter(Boolean).join(" · "));
        panel.append(seen,label);
      }
      if (items.length || synced===false) {
        const note=document.createElement("p");
        note.textContent=(synced===false?"Garmin sync unavailable. ":"")+
          (items.length?"Submitting skips unchecked workouts, including overnight.":"You can still log activities.");
        panel.append(note);
      }
      updateChoices();
    } catch {
      panel.textContent="Garmin unavailable. You can still log activities.";
    }
  }

  function clear() {
    try { sessionStorage.removeItem(storageKey); } catch {}
  }
  function save() {
    if (!input.value && !choices.length) return clear();
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({text:input.value, key:key.value, choices:choices.length ? Object.fromEntries(choices.map(b=>[b.value,b.checked])) : draftChoices}));
    } catch {
      status.textContent = "Draft storage unavailable. Keep this page open until saved.";
    }
  }
  function restore() {
    try {
      const draft = JSON.parse(sessionStorage.getItem(storageKey));
      if (!draft?.key || typeof draft.text !== "string") return;
      draftChoices=draft.choices ?? {};
      input.value = draft.text;
      key.value = draft.key;
      status.textContent = "Draft restored in this tab.";
    } catch {}
  }
  function processing(on) {
    busy = on;
    input.readOnly = on;
    for (const box of choices) box.disabled=on;
    button.disabled = on;
    button.textContent = on ? "Recording…" : buttonText();
    form.setAttribute("aria-busy", String(on));
  }
  restore();
  loadWorkouts();
  input.addEventListener("input", () => {
    button.textContent=buttonText();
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
    loadWorkouts();
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    if (!input.value.trim() && !choices.length) {
      input.setCustomValidity("Write something first.");
      input.reportValidity();
      return;
    }
    const body=new FormData(form);
    processing(true);
    save();
    status.textContent = "Waiting for confirmation…";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch(form.action, {
        method:"POST", body, headers:{Accept:"application/json"},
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
      if (response.status === 412) {
        status.textContent="Workout list changed. Reload Home and check your Journal before retrying.";
        return;
      }
      if (response.status === 409) {
        key.value = crypto.randomUUID();
        save();
        status.textContent = "The earlier version was saved. Check your Journal. Submitting again will add a separate entry.";
        return;
      }
      if (!response.ok) throw Error();
      const {location,skipped} = await response.json();
      if (skipped) {
        clear();
        panel.replaceChildren();
        choices=[];
        updateChoices();
        status.textContent="Workouts skipped. Nothing added to your Journal.";
        return;
      }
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
