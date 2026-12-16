const status = document.getElementById("status");
const api = document.getElementById("api");
const token = document.getElementById("token");

chrome.storage.local.get(["apiUrl", "assistToken"]).then((stored) => {
  if (stored.apiUrl) api.value = stored.apiUrl;
  if (stored.assistToken) token.value = stored.assistToken;
});

document.getElementById("fill").addEventListener("click", async () => {
  status.textContent = "Reading page fields…";
  await chrome.storage.local.set({
    apiUrl: api.value.trim(),
    assistToken: token.value.trim(),
  });
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!tab || !/^https:\/\//.test(tab.url || "")) {
      status.textContent = "Open your job application tab first.";
      return;
    }
    const [{ result: fields }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });
    const response = await fetch(
      `${api.value.trim().replace(/\/$/, "")}/api/assist/plan`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-northstar-assist-token": token.value.trim(),
        },
        body: JSON.stringify({ url: tab.url, fields }),
      },
    );
    const plan = await response.json();
    if (!response.ok) {
      status.textContent = plan.error || "Assist request failed.";
      return;
    }
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (fillPlan) => window.__northstarFill(fillPlan),
      args: [plan],
    });
    const unresolved = (result.unresolved || []).map((item) => item.label);
    status.textContent =
      `Filled ${result.filled} field(s). Review the page, then press Submit yourself.` +
      (unresolved.length
        ? `\nStill unknown:\n- ${unresolved.join("\n- ")}`
        : "");
  } catch (error) {
    status.textContent = `Could not fill: ${error.message}`;
  }
});

document.getElementById("capture").addEventListener("click", async () => {
  status.textContent = "Reading visible job text…";
  await chrome.storage.local.set({
    apiUrl: api.value.trim(),
    assistToken: token.value.trim(),
  });
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!tab || !/^https:\/\//.test(tab.url || "")) {
      status.textContent = "Open a job posting tab first.";
      return;
    }
    const [{ result: pageText }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => (document.body ? document.body.innerText.slice(0, 8000) : ""),
    });
    const response = await fetch(
      `${api.value.trim().replace(/\/$/, "")}/api/intake/capture`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-northstar-assist-token": token.value.trim(),
        },
        body: JSON.stringify({
          channel: "browser",
          url: tab.url,
          text: pageText,
        }),
      },
    );
    const result = await response.json();
    status.textContent = result.ok
      ? `Added: ${result.job.title}. It will be scored and included in the next digest.`
      : result.reason || result.error || "Capture failed.";
  } catch (error) {
    status.textContent = `Could not capture: ${error.message}`;
  }
});
