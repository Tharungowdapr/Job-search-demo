import { apiJson } from "./api.js";

const form = document.getElementById("login-form");
form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const error = document.getElementById("login-error");
  error.textContent = "";
  try {
    await apiJson("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        password: document.getElementById("login-password").value,
        totp: document.getElementById("login-totp").value,
      }),
    });
    window.location.href = "/";
  } catch (err) {
    error.textContent = err.message;
  }
});
