// ========================================
// Project Details Dialog
// ========================================
const projectButtons = document.querySelectorAll("[data-project-target]");
const projectDialogs = document.querySelectorAll(".project-dialog");

projectButtons.forEach(button => {
    button.addEventListener("click", () => {
        const dialog = document.getElementById(
            button.dataset.projectTarget
        );
        if (dialog && !dialog.open) {
            dialog.showModal();
        }
    });
});


// Close when clicking outside the dialog
projectDialogs.forEach(dialog => {
    dialog.addEventListener("click", event => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const clickedOutside =
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom;
        if (clickedOutside) {
            dialog.close();
        }
    });
});


// ========================================
// Project Image Gallery
// ========================================
const projectGalleries = document.querySelectorAll("[data-gallery]");
const slideInterval = 4000;
const galleryReducedMotion = window.matchMedia( "(prefers-reduced-motion: reduce)" );

projectGalleries.forEach(gallery => {
    const slides = gallery.querySelectorAll(".project-slide");
    const previousButton = gallery.querySelector(".gallery-prev");
    const nextButton = gallery.querySelector(".gallery-next");

    if (slides.length <= 1 ||
        !previousButton ||
        !nextButton) return;

    let currentSlide = 0;
    let slideTimer;
    let isVisible = false;
    let isHovered = false;


    // Display selected image
    function showSlide(index) {
        slides[currentSlide].hidden = true;
        currentSlide =
            (index + slides.length) % slides.length;
        slides[currentSlide].hidden = false;
    }


    // Automatic slideshow
    function stopSlideshow() {
        clearInterval(slideTimer);
    }

    function startSlideshow() {
        stopSlideshow();
        if (!isVisible ||
            isHovered ||
            document.hidden ||
            galleryReducedMotion.matches ||
            gallery.matches(":focus-within")) return;
        slideTimer = setInterval(() => {
            showSlide(currentSlide + 1);
        }, slideInterval);
    }

    // Manual navigation
    previousButton.addEventListener("click", () => {
        showSlide(currentSlide - 1);
        startSlideshow();
    });

    nextButton.addEventListener("click", () => {
        showSlide(currentSlide + 1);
        startSlideshow();
    });

    // Pause during interaction
    gallery.addEventListener("pointerenter", event => {
        if (event.pointerType === "mouse") {
            isHovered = true;
            stopSlideshow();
        }
    });

    gallery.addEventListener("pointerleave", event => {
        if (event.pointerType === "mouse") {
            isHovered = false;
            startSlideshow();
        }
    });

    gallery.addEventListener("focusin", stopSlideshow);

    gallery.addEventListener("focusout", () => {
        requestAnimationFrame(startSlideshow);
    });

    // Pause when outside the viewport
    const observer = new IntersectionObserver(
        ([entry]) => {
            isVisible =
                entry.isIntersecting &&
                entry.intersectionRatio >= 0.2;
            startSlideshow();
        },
        { threshold: 0.2 }
    );

    observer.observe(gallery);

    // Pause when browser tab is inactive
    document.addEventListener(
        "visibilitychange",
        startSlideshow
    );

    galleryReducedMotion.addEventListener(
        "change",
        startSlideshow
    );
});