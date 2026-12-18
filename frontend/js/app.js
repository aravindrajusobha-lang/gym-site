const contactForm = document.querySelector(".contact-form");
const programContainer = document.querySelector(".service-container");
const programStatus = document.querySelector("#program-status");
const planContainer = document.querySelector(".plans");
const planStatus = document.querySelector("#plan-status");

async function getApiData(endpoint) {
    const response = await fetch(endpoint);
    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.error || `Request failed with status ${response.status}.`);
    }

    return result;
}

function createTextElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) {
        element.className = className;
    }
    element.textContent = text;
    return element;
}

async function loadPrograms() {
    try {
        const { programs } = await getApiData("/api/programs");
        const cards = programs.map((program) => {
            const card = createTextElement("article", "service-card", "");
            card.append(
                createTextElement("div", "icon", program.icon),
                createTextElement("h3", "", program.name),
                createTextElement("p", "", program.description),
            );
            return card;
        });
        programContainer.replaceChildren(...cards);
    } catch (error) {
        console.error("Unable to load programs:", error);
        programStatus.textContent = "Programs could not be refreshed. Showing the available list.";
    }
}

async function loadMembershipPlans() {
    try {
        const { plans } = await getApiData("/api/membership-plans");
        const cards = plans.map((plan) => {
            const card = createTextElement(
                "article",
                plan.featured ? "plan-card featured" : "plan-card",
                "",
            );
            if (plan.featured) {
                card.append(createTextElement("div", "popular", "MOST POPULAR"));
            }

            card.append(
                createTextElement("h3", "", plan.name),
            );

            const price = createTextElement("div", "price", `₹${plan.priceInRupees} `);
            price.append(createTextElement("span", "", "/ Month"));
            card.append(price);

            const features = document.createElement("ul");
            for (const feature of plan.features) {
                features.append(createTextElement("li", "", `✔ ${feature}`));
            }
            card.append(features);

            const link = createTextElement("a", "", plan.buttonLabel);
            link.href = "/contact";
            card.append(link);
            return card;
        });
        planContainer.replaceChildren(...cards);
    } catch (error) {
        console.error("Unable to load membership plans:", error);
        planStatus.textContent = "Membership plans could not be refreshed. Showing the available list.";
    }
}

if (programContainer) {
    loadPrograms();
}
if (planContainer) {
    loadMembershipPlans();
}

if (contactForm) contactForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const submitButton = contactForm.querySelector('button[type="submit"]');
    const status = contactForm.querySelector(".form-status");
    const formData = new FormData(contactForm);

    submitButton.disabled = true;
    status.textContent = "Sending your message...";

    try {
        const response = await fetch("/api/contact", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(Object.fromEntries(formData)),
        });
        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Unable to send your message.");
        }

        contactForm.reset();
        status.textContent = result.message;
    } catch (error) {
        status.textContent = error.message || "Unable to send your message. Please try again.";
    } finally {
        submitButton.disabled = false;
    }
});
