const skillsSection = document.getElementById("skills");
const skillBadges = document.querySelectorAll(".skill-badge");
const skillDetails = document.getElementById("skill-details");
const skillName = document.querySelector(".skill-detail-name");
const skillExperience = document.querySelector(".skill-detail-experience");
const skillDescription = document.querySelector(".skill-detail-description" );
const skillClose = document.querySelector(".skill-detail-close");

let activeSkill = null;
const desktopScreen = window.matchMedia( "(min-width: 769px)" );
const popoverGap = 12;


// ========================================
// Skills — Desktop Popover Position
// ========================================

function positionPopover() {
    if (!activeSkill ||
        skillDetails.hidden ||
        !desktopScreen.matches) {
        return;
    }

    const badgeRect = activeSkill.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const popoverWidth = skillDetails.offsetWidth;
    const popoverHeight = skillDetails.offsetHeight;
    const navbar = document.getElementById("navbar");

    const navbarBottom = navbar ? navbar.getBoundingClientRect().bottom : 0;

    const topBoundary = Math.max(
        popoverGap,
        navbarBottom + popoverGap
    );

    // Close when the selected badge leaves the visible area
    if (
        badgeRect.bottom <= topBoundary ||
        badgeRect.top >= viewportHeight
    ) {
        closeSkill();
        return;
    }

    // Default position: right of selected badge
    let left = badgeRect.right + popoverGap;
    let top = badgeRect.top;

    // Move to the left if the right side has insufficient space
    if (left + popoverWidth > viewportWidth - popoverGap) {
        left = badgeRect.left - popoverWidth - popoverGap;
    }

    // Fallback: place below the selected badge
    if (left < popoverGap) {
        left = badgeRect.left;
        top = badgeRect.bottom + popoverGap;
    }

    // Prevent horizontal overflow
    left = Math.max(
        popoverGap,
        Math.min(
            left,
            viewportWidth - popoverWidth - popoverGap
        )
    );

    // Prevent vertical overflow
    top = Math.max(
        topBoundary,
        Math.min(
            top,
            viewportHeight - popoverHeight - popoverGap
        )
    );

    // Apply calculated position
    skillDetails.style.left = `${left}px`;
    skillDetails.style.top = `${top}px`;
}


// ========================================
// Skills — Responsive Details Layout
// ========================================
function updateSkillLayout() {
    if (!activeSkill) return;
    if (desktopScreen.matches) {
        skillsSection.appendChild(skillDetails);
        positionPopover();
    } else {
        const activeCard = activeSkill.closest(".skill-card");
        activeCard.appendChild(skillDetails);
        skillDetails.style.removeProperty("left");
        skillDetails.style.removeProperty("top");
    }
}


// ========================================
// Skills — Close Details
// ========================================
function closeSkill() {
    skillBadges.forEach(badge => {
        badge.classList.remove("active");
        badge.setAttribute("aria-expanded", "false");
    });

    skillDetails.hidden = true;
    skillsSection.appendChild(skillDetails);
    skillDetails.style.removeProperty("left");
    skillDetails.style.removeProperty("top");
    activeSkill = null;
}


// ========================================
// Skills — Open Details
// ========================================
function openSkill(badge) {

    // Close when the same badge is selected
    if (activeSkill === badge) {
        closeSkill();
        return;
    }

    // Reset previous selection
    skillBadges.forEach(item => {
        item.classList.remove("active");
        item.setAttribute("aria-expanded", "false");
    });


    activeSkill = badge;
    activeSkill.classList.add("active");
    activeSkill.setAttribute("aria-expanded", "true");

    skillName.textContent = badge.dataset.name;
    skillExperience.textContent = badge.dataset.experience;
    skillDescription.textContent = badge.dataset.description;

    skillDetails.hidden = false;
    updateSkillLayout();
}


// ========================================
// Skills — Close and Restore Focus
// ========================================
function dismissSkill() {
    const previousSkill = activeSkill;
    closeSkill();
    previousSkill?.focus();
}


// ========================================
// Skills — Initialization
// ========================================
if (skillsSection && skillDetails &&
    skillName && skillExperience &&
    skillDescription && skillClose) {

    skillBadges.forEach(badge => {
        badge.addEventListener("click", () => {
            openSkill(badge);
        });
    });

    skillClose.addEventListener("click", dismissSkill);

    // Close when clicking outside
    document.addEventListener("click", event => {
        if (!activeSkill) return;
        const clickedBadge = event.target.closest(".skill-badge");
        const clickedDetails = skillDetails.contains(event.target);
        if (!clickedBadge && !clickedDetails) {
            closeSkill();
        }
    });

    // Close when pressing Escape
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && activeSkill) {
            dismissSkill();
        }
    });

    // Update position when resizing the window
    window.addEventListener("resize", () => {
        updateSkillLayout();
    });

    // Update floating position when scrolling
    window.addEventListener("scroll", () => {
        positionPopover();
    }, { passive: true });

}