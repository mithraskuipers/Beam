(() => {
  "use strict";

  const form = document.getElementById("passwordForm");
  const enabled = document.body.dataset.passwordEnabled === "true";
  const status = document.getElementById("passwordStatus");
  const currentInput = document.getElementById("currentPassword");
  const passwordInput = document.getElementById("newPassword");
  const confirmInput = document.getElementById("confirmPassword");
  const saveButton = document.getElementById("savePasswordBtn");
  const disableButton = document.getElementById("disablePasswordBtn");
  const lockButton = document.getElementById("lockBeamBtn");
  const settings = document.getElementById("passwordSettings");

  function showMessage(message) {
    status.textContent = message;
    settings.open = true;
  }

  confirmInput?.addEventListener("input", () => confirmInput.setCustomValidity(""));

  async function sendConfig(body) {
    const response = await fetch("/api/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not update password protection.");
    return result;
  }

  if (form) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (passwordInput.value !== confirmInput.value) {
        confirmInput.setCustomValidity("The passwords do not match.");
        confirmInput.reportValidity();
        return;
      }
      confirmInput.setCustomValidity("");
      saveButton.disabled = true;
      try {
        await sendConfig({
          current_password: currentInput ? currentInput.value : "",
          password: passwordInput.value,
          confirm_password: confirmInput.value,
        });
        window.location.reload();
      } catch (error) {
        showMessage(error.message || "Could not update password protection.");
      } finally {
        saveButton.disabled = false;
      }
    });
  }

  if (disableButton) {
    disableButton.addEventListener("click", async () => {
      if (!currentInput || !currentInput.value) {
        currentInput?.focus();
        showMessage("Enter your current password first.");
        return;
      }
      disableButton.disabled = true;
      try {
        await sendConfig({ current_password: currentInput.value, disable: true });
        window.location.reload();
      } catch (error) {
        showMessage(error.message || "Could not turn off password protection.");
      } finally {
        disableButton.disabled = false;
      }
    });
  }

  if (lockButton) {
    lockButton.addEventListener("click", async () => {
      lockButton.disabled = true;
      try {
        const response = await fetch("/api/auth/logout", { method: "POST" });
        if (!response.ok) throw new Error("Could not lock Beam.");
        window.location.assign("/auth");
      } catch (error) {
        showMessage(error.message || "Could not sign out.");
        lockButton.disabled = false;
      }
    });
  }

  if (!enabled) {
    passwordInput?.addEventListener("input", () => {
      if (passwordInput.value.length < 12) {
        passwordInput.setCustomValidity("Use at least 12 characters.");
      } else {
        passwordInput.setCustomValidity("");
      }
    });
  }
})();
