const experienceToggles = document.querySelectorAll(".experience-read-more");

experienceToggles.forEach((button, index) => {

    const card = button.closest(".experience-card");
    const details = card?.querySelector(".experience-more");
    if (!details) return;

    const label = button.querySelector("span");
    let collapseAnimation;
    details.id = `experience-more-${index}`;
    button.setAttribute("aria-controls", details.id);

    button.addEventListener("click", () => {

        const isExpanded = button.getAttribute("aria-expanded") === "true";
        const currentHeight = details.hidden ? 0 : details.getBoundingClientRect().height;

        collapseAnimation?.cancel();

        button.setAttribute("aria-expanded", !isExpanded);

        label.textContent = isExpanded ? "Read More" : "Read Less";

        if (window.matchMedia(
            "(prefers-reduced-motion: reduce)"
        ).matches) {
            details.hidden = isExpanded;
            return;
        }

        details.hidden = false;
        const targetHeight = isExpanded ? 0 : details.scrollHeight;

        collapseAnimation = details.animate(
            [
                { height: `${currentHeight}px` },
                { height: `${targetHeight}px` }
            ],
            {
                duration: 350,
                easing: "ease-in-out",
                fill: "both"
            }
        );

        collapseAnimation.onfinish = () => {
            details.hidden = isExpanded;
            collapseAnimation.cancel();
            collapseAnimation = null;
        };

    });
});


// Scroll reveal for experience section
const experienceRevealElements = document.querySelectorAll(
    ".experience .section-header, .experience-item"
);

if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {

    const experienceObserver = new IntersectionObserver(
        (entries, observer) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.remove("reveal-pending");
                    entry.target.classList.add("revealed");
                    observer.unobserve(entry.target);
                }
            });
        },

        {
            threshold: 0.1
        }
    );

    experienceRevealElements.forEach(element => {
        element.classList.add("reveal-pending");
        experienceObserver.observe(element);
    });
}