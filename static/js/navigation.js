//mobile navigation behavior
const navbar = document.getElementById("navbar");
const mainNav = document.getElementById("main-nav");
const navToggle = document.getElementById("nav-toggle");

function setNavState(isOpen) {
    mainNav.classList.toggle("show", isOpen);

    navToggle.setAttribute("aria-expanded", isOpen);

    navToggle.querySelector("i").className =
        isOpen ? "bi bi-x-lg" : "bi bi-list";
}

navToggle.addEventListener("click", () => {
    setNavState(!mainNav.classList.contains("show"));
});

navbar.querySelectorAll("a").forEach(link => {
    link.addEventListener("click", () => {
        setNavState(false);
    });
});

document.addEventListener("click", event => {
    if (!navbar.contains(event.target)) {
        setNavState(false);
    }
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        setNavState(false);
    }
});

// Reset when switching to desktop
window.matchMedia("(max-width: 768px)")
    .addEventListener("change", () => {
        setNavState(false);
    });
