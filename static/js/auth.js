(() => {
  "use strict";

  const form = document.getElementById("loginForm");
  const passwordInput = document.getElementById("loginPassword");
  const errorEl = document.getElementById("loginError");
  const button = document.getElementById("loginButton");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorEl.textContent = "";
    button.disabled = true;
    button.textContent = "Checking…";
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: passwordInput.value }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not unlock Beam.");
      window.location.assign("/");
    } catch (error) {
      errorEl.textContent = error.message || "Could not unlock Beam.";
      passwordInput.select();
    } finally {
      button.disabled = false;
      button.textContent = "Continue";
    }
  });
})();
