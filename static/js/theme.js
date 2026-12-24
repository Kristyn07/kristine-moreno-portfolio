const root = document.documentElement;
const themeToggle = document.getElementById("theme-toggle");

const systemTheme = window.matchMedia(
    "(prefers-color-scheme: dark)"
);

function getCurrentTheme() {
    return root.dataset.theme ||
        (systemTheme.matches ? "dark" : "light");
}

function updateThemeIcon() {
    const isDark = getCurrentTheme() === "dark";

    themeToggle.querySelector("i").className =
        isDark ? "bi bi-sun" : "bi bi-moon";

    themeToggle.setAttribute(
        "aria-label",
        isDark ? "Switch to light mode" : "Switch to dark mode"
    );
}

const savedTheme = localStorage.getItem("theme");

if (savedTheme === "light" || savedTheme === "dark") {
    root.dataset.theme = savedTheme;
}

// Toggle theme
themeToggle.addEventListener("click", () => {
    const newTheme =
        getCurrentTheme() === "dark" ? "light" : "dark";

    root.dataset.theme = newTheme;
    localStorage.setItem("theme", newTheme);

    updateThemeIcon();
});

systemTheme.addEventListener("change", updateThemeIcon);

updateThemeIcon();