// ========================================
// Contact — Initialization
// ========================================
function initContact() {

    const elements = {
        open: document.getElementById("contact-open"),
        dialog: document.getElementById("contact-dialog"),
        form: document.getElementById("contact-form"),
        submit: document.getElementById("contact-submit"),
        status: document.getElementById("contact-status"),
        success: document.getElementById("contact-success"),
        successTitle: document.getElementById("contact-success-title"),
        successClose: document.getElementById("contact-success-close"),
        sendAnother: document.getElementById("contact-send-another"),
        name: document.getElementById("contact-name"),
        turnstile: document.getElementById("contact-turnstile")
    };

    if (Object.values(elements).some(element => !element)) return;

    const {
        open,
        dialog,
        form,
        submit,
        status,
        success,
        successTitle,
        successClose,
        sendAnother,
        name,
        turnstile
    } = elements;

    const submitLabel = submit.querySelector("span");

    if (!submitLabel) return;

    const fields = form.querySelectorAll( 'input:not([type="hidden"]), textarea' );
    const { sitekey } = turnstile.dataset;
    const turnstileScript =document.getElementById("turnstile-script");
    const validationErrors = new Map();
    const SCRIPT_LOAD_TIMEOUT = 10000;

    let isSubmitting = false;
    let isVerified = false;
    let successSeen = false;
    let widgetId = null;
    let challengeGeneration = 0;
    let scriptLoadTimer = null;
    let verificationNotice = "";

    updateSubmitState();


    // ========================================
    // Contact — Form State & Feedback
    // ========================================

    function updateSubmitState() {
        submit.disabled = isSubmitting || !isVerified;
    }

    function setVerified(state) {
        isVerified = state;
        updateSubmitState();
    }

    function setSubmitting(state) {
        isSubmitting = state;
        updateSubmitState();
        submitLabel.textContent = state? "Sending..." : "Send Message";
        form.setAttribute("aria-busy", String(state));
        fields.forEach(field => {
            field.readOnly = state;
        });
    }

    function setStatus(message = "", type = "") {
        status.textContent = message;
        status.classList.toggle("success", type === "success");
        status.classList.toggle("error", type === "error");
    }

    function clearErrors() {
        validationErrors.clear();
        verificationNotice = "";
        fields.forEach(field => {
            field.removeAttribute("aria-invalid");
        });
        setStatus();
    }

    function setVerificationNotice(message = "", type = "") {
        // Preserve existing field validation errors.
        if (validationErrors.size) return;
        // Preserve delivery or validation error messages.
        if (
            status.textContent &&
            status.textContent !== verificationNotice
        ) return;
        verificationNotice = message;
        setStatus(message, type);
    }

    function showSuccess() {
        removeChallenge();
        form.hidden = true;
        success.hidden = false;
        dialog.classList.add("is-success");
        dialog.setAttribute(
            "aria-labelledby",
            "contact-success-title"
        );

        if (dialog.open) {
            successSeen = true;
            successTitle.focus();
        }
    }

    function showForm() {
        success.hidden = true;
        form.hidden = false;
        dialog.classList.remove("is-success");
        dialog.setAttribute(
            "aria-labelledby",
            "contact-dialog-title"
        );
        successSeen = false;
        clearErrors();
        renderChallenge();
    }


    // ========================================
    // Contact — Security Verification
    // ========================================
    function clearScriptTimer() {
        clearTimeout(scriptLoadTimer);
        scriptLoadTimer = null;
    }

    function removeChallenge() {
        clearScriptTimer();
        challengeGeneration++;
        setVerified(false);
        const previousWidgetId = widgetId;
        widgetId = null;

        if (window.turnstile &&previousWidgetId !== null) {
            try {
                window.turnstile.remove(previousWidgetId);
            } catch (error) {
                console.warn(
                    "Unable to remove previous verification widget."
                );
            }
        }
    }

    function renderChallenge() {
        if (
            !dialog.open ||
            form.hidden ||
            isSubmitting ||
            widgetId !== null
        ) return;

        setVerified(false);

        if (!sitekey) {
            setVerificationNotice(
                "Security verification is not configured.",
                "error"
            );
            return;
        }

        if (!window.turnstile) {
            setVerificationNotice("Loading security verification...");
            
            if (scriptLoadTimer === null) {
                scriptLoadTimer = setTimeout(() => {
                    scriptLoadTimer = null;

                    if (
                        dialog.open &&
                        !form.hidden &&
                        !window.turnstile
                    ) {
                        setVerificationNotice(
                            "Unable to load security verification. " +
                            "Please refresh the page.",
                            "error"
                        );
                    }

                }, SCRIPT_LOAD_TIMEOUT);
            }
            return;
        }

        clearScriptTimer();
        const api = window.turnstile;
        const generation = ++challengeGeneration;

        function isCurrentChallenge() {
            return (
                generation === challengeGeneration &&
                dialog.open &&
                !form.hidden &&
                !isSubmitting
            );
        }

        function onChallengeFailure(message) {
            if (!isCurrentChallenge()) return;
            setVerified(false);
            setVerificationNotice(message, "error");
        }

        try {
            const renderedWidgetId = api.render(
                turnstile,
                {
                    sitekey,
                    theme: "auto",
                    appearance: "always",
                    size: turnstile.clientWidth >= 300 ? "flexible" : "compact",
                    action: "contact",
                    callback: token => {
                        if (
                            !isCurrentChallenge() ||
                            !token
                        ) return;
                        setVerified(true);
                        setVerificationNotice();
                    },

                    "expired-callback": () => onChallengeFailure(
                        "Security verification expired. Please verify again."
                    ),

                    "timeout-callback": () => onChallengeFailure(
                        "Security verification timed out. Please try again."
                    ),

                    "error-callback": () => onChallengeFailure(
                        "Security verification could not be completed. " +
                        "Please try again."
                    )
                }
            );

            if (generation === challengeGeneration) {
                widgetId = renderedWidgetId;
            } else {
                api.remove(renderedWidgetId);
            }
        } catch (error) {
            setVerified(false);
            setVerificationNotice(
                "Security verification is unavailable. " +
                "Please refresh the page.",
                "error"
            );
        }
    }

    function renewChallenge() {
        removeChallenge();
        renderChallenge();
    }


    // ========================================
    // Contact — Form Validation
    // ========================================
    function updateValidationStatus() {
        setStatus(
            [...validationErrors.values()].join("\n"),
            validationErrors.size ? "error" : ""
        );

    }

    function displayValidationErrors(errors) {
        clearErrors();
        Object.entries(errors).forEach(([fieldName, message]) => {

            if (
                typeof message !== "string" ||
                !message
            ) return;

            const field = form.elements.namedItem(fieldName);
            validationErrors.set(fieldName, message);

            if (field instanceof HTMLElement) {
                field.setAttribute("aria-invalid", "true");
            }
        });

        updateValidationStatus();

        if (dialog.open) {
            form.querySelector(
                '[aria-invalid="true"]'
            )?.focus();
        }

    }

    function handleFieldInput(event) {
        const field = event.target;
        if (!validationErrors.has(field.name)) return;
        field.removeAttribute("aria-invalid");
        validationErrors.delete(field.name);
        updateValidationStatus();
    }


    // ========================================
    // Contact — AJAX Submission
    // ========================================
    async function submitMessage(event) {
        event.preventDefault();
        if (isSubmitting) return;
        const formData = new FormData(form);

        // Security verification
        if (!isVerified || !formData.get("cf-turnstile-response") ) {
            setVerified(false);
            setStatus(
                window.turnstile
                    ? "Please complete the security verification."
                    : "Security verification is unavailable. " +
                    "Please refresh the page.",
                "error"
            );
            verificationNotice = status.textContent;
            renewChallenge();
            return;
        }

        clearErrors();
        setSubmitting(true);
        setVerified(false);

        try {
            const response = await fetch(form.action, {
                method: form.method.toUpperCase(),
                credentials: "same-origin",
                body: formData,
                headers: {
                    "Accept": "application/json"
                }
            });

            const result = await response.json()
                .catch(() => null);

            // Server-side validation errors
            if (
                response.status === 400 &&
                result?.errors &&
                typeof result.errors === "object"
            ) {
                displayValidationErrors(result.errors);
                return;
            }


            // Other server errors

            if (!response.ok || result?.success !== true) {
                setStatus(
                    typeof result?.message === "string"
                        ? result.message
                        : "Unable to send your message. Please try again.",
                    "error"
                );
                return;
            }

            // Successful submission
            form.reset();
            showSuccess();
        } catch (error) {
            setStatus(
                "Unable to confirm message delivery. " +
                "Please check your connection.",
                "error"
            );
        } finally {
            removeChallenge();
            setSubmitting(false);
            if (dialog.open && !form.hidden) {
                renderChallenge();
            }
        }
    }


    // ========================================
    // Contact — Event Listeners
    // ========================================
    open.addEventListener("click", () => {
        if (dialog.open) return;
        dialog.showModal();

        if (!success.hidden) {
            successSeen = true;
            successTitle.focus();
        } else {
            renderChallenge();
        }

    });

    successClose.addEventListener(
        "click",
        () => dialog.close()
    );

    sendAnother.addEventListener("click", () => {
        showForm();
        name.focus();
    });

    dialog.addEventListener("close", () => {
        if (dialog.open) return;
        removeChallenge();
        if (successSeen) {
            showForm();
        }

    });

    // Close when clicking outside the dialog
    dialog.addEventListener("click", event => {
        if (event.target !== dialog) return;

        const { left, right, top, bottom } = dialog.getBoundingClientRect();

        if (
            event.clientX < left ||
            event.clientX > right ||
            event.clientY < top ||
            event.clientY > bottom
        ) {
            dialog.close();
        }

    });


    // Cloudflare script events
    turnstileScript?.addEventListener(
        "load",
        renderChallenge
    );

    turnstileScript?.addEventListener("error", () => {
        if (
            dialog.open &&
            !form.hidden &&
            !isSubmitting
        ) {
            setVerificationNotice(
                "Unable to load security verification. " +
                "Please refresh the page.",
                "error"
            );
        }
    });


    // Contact form events

    form.addEventListener(
        "input",
        handleFieldInput
    );

    form.addEventListener(
        "submit",
        submitMessage
    );

}

initContact();