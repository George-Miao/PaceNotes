// Included only in the account document, after its native controls.
const selector = "form[data-account-action]";
const error = document.getElementById("account-error");
let pending = false;
let expiryFormat;

function showLocalExpirations(list) {
  for (const time of list.querySelectorAll("time[datetime]")) {
    expiryFormat ??= new Intl.DateTimeFormat(document.documentElement.lang, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    });
    time.textContent = expiryFormat.format(Date.parse(time.dateTime));
  }
}

function setPending(value) {
  pending = value;
  for (const control of document.querySelectorAll(`${selector} button`)) control.disabled = value;
}

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches(selector)) return;
  event.preventDefault();
  if (pending) return;
  const body = new URLSearchParams(new FormData(form));
  const page = form.dataset.accountAction;
  const action = body.get("action");
  const token = form.elements.namedItem("token");
  if (token) token.value = "";
  setPending(true);
  error.hidden = true;
  try {
    const response = await fetch(form.getAttribute("action"), {
      method: "POST",
      body,
      headers: { "X-PaceNotes-Action": page },
      mode: "same-origin",
      redirect: "error",
    });
    if (!response.ok) {
      if (page === "gohan" && response.headers.get("content-type")?.startsWith("text/plain"))
        error.textContent = await response.text();
      else
        error.textContent =
          action === "create" && response.status === 400
            ? error.dataset.invalid
            : error.dataset.failed;
      error.hidden = false;
      return;
    }
    const fragment = new DOMParser().parseFromString(await response.text(), "text/html");
    if (page === "gohan") {
      const panel = fragment.getElementById("gohan-results");
      if (!panel) throw new Error();
      document.getElementById("gohan-results").replaceWith(panel);
      panel.focus();
      if (action === "connect" || action === "disconnect") {
        try {
          localStorage.setItem("pacenotes-gohan-changed", crypto.randomUUID());
        } catch {
          // Storage can be disabled. The server-side change still succeeded.
        }
      }
      return;
    }
    const receipt = fragment.getElementById("key-receipt");
    const results = fragment.getElementById("key-results");
    if (!receipt || !results) throw new Error();
    showLocalExpirations(results);
    document.getElementById("key-receipt").replaceWith(receipt);
    document.getElementById("key-results").replaceWith(results);
    if (form.isConnected) {
      form.reset();
      receipt.focus();
    } else {
      results.focus();
    }
  } catch {
    error.textContent = error.dataset.failed;
    error.hidden = false;
  } finally {
    setPending(false);
  }
});
const keys = document.getElementById("key-results");
if (keys) showLocalExpirations(keys);
setPending(false);
