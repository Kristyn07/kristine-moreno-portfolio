// ========================================
// Section Label — Scroll Typing Animation
// ========================================
const sectionLabels = document.querySelectorAll(".section-label");

const labelObserver = new IntersectionObserver(
    entries => {

        entries.forEach(entry => {
            const labels =
                entry.target.querySelectorAll(".section-label");
            labels.forEach(label => {
                label.classList.toggle(
                    "typing-active",
                    entry.isIntersecting
                );
                label.classList.toggle(
                    "typing-pending",
                    !entry.isIntersecting
                );
            });
        });
    },
    { threshold: 0.1 }
);

sectionLabels.forEach(label => {
    label.style.setProperty(
        "--label-length",
        Math.max(1, label.textContent.trim().length)
    );
    label.classList.add("typing-pending");
    labelObserver.observe(label.parentElement);
});