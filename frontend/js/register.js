const authPanel = document.querySelector("#auth-panel");
const dashboardPanel = document.querySelector("#dashboard-panel");
const registerForm = document.querySelector("#register-form");
const loginForm = document.querySelector("#login-form");
const authStatus = document.querySelector("#auth-status");
const dashboardStatus = document.querySelector("#dashboard-status");
const registerTab = document.querySelector("#show-register");
const loginTab = document.querySelector("#show-login");

function showAuthMode(mode) {
    const registering = mode === "register";
    registerForm.hidden = !registering;
    loginForm.hidden = registering;
    registerTab.classList.toggle("active", registering);
    loginTab.classList.toggle("active", !registering);
    registerTab.setAttribute("aria-selected", String(registering));
    loginTab.setAttribute("aria-selected", String(!registering));
    authStatus.textContent = "";
}

function showDashboard(member) {
    authPanel.hidden = true;
    dashboardPanel.hidden = false;
    document.querySelector("#dashboard-name").textContent = member.fullName;
    document.querySelector("#dashboard-email").textContent = member.email;
    document.querySelector("#dashboard-phone").textContent = member.phone;
    document.querySelector("#dashboard-created").textContent =
        new Date(member.createdAt).toLocaleDateString();
}

async function requestJson(url, options) {
    const response = await fetch(url, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...(options && options.headers),
        },
    });
    const result = await response.json();
    if (!response.ok) {
        throw new Error(result.error || "The request could not be completed.");
    }
    return result;
}

async function submitAuthForm(event, endpoint, form, buttonLabel) {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = "PLEASE WAIT...";
    authStatus.textContent = "";

    try {
        const values = Object.fromEntries(new FormData(form));
        const { member } = await requestJson(endpoint, {
            method: "POST",
            body: JSON.stringify(values),
        });
        form.reset();
        showDashboard(member);
    } catch (error) {
        authStatus.textContent = error.message;
    } finally {
        button.disabled = false;
        button.textContent = buttonLabel;
    }
}

registerTab.addEventListener("click", () => showAuthMode("register"));
loginTab.addEventListener("click", () => showAuthMode("login"));
registerForm.addEventListener("submit", (event) =>
    submitAuthForm(event, "/api/auth/register", registerForm, "CREATE ACCOUNT"),
);
loginForm.addEventListener("submit", (event) =>
    submitAuthForm(event, "/api/auth/login", loginForm, "SIGN IN"),
);

document.querySelector("#logout-button").addEventListener("click", async () => {
    const button = document.querySelector("#logout-button");
    button.disabled = true;
    dashboardStatus.textContent = "";
    try {
        await requestJson("/api/auth/logout", { method: "POST" });
        dashboardPanel.hidden = true;
        authPanel.hidden = false;
        showAuthMode("login");
    } catch (error) {
        dashboardStatus.textContent = error.message;
    } finally {
        button.disabled = false;
    }
});

requestJson("/api/auth/me")
    .then(({ member }) => showDashboard(member))
    .catch((error) => {
        if (error.message !== "Please sign in to view your dashboard.") {
            authStatus.textContent = error.message;
        }
    });
