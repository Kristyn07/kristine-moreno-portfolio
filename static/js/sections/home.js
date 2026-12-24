const typingCode = document.getElementById("typing-code");
const lineNumbers = document.getElementById("line-numbers");
const terminalOutput = document.getElementById("terminal-output");
const runButton = document.getElementById("run-code");
const fileTabs = document.querySelectorAll(".ide-tab");
const ide = document.querySelector(".ide");
const editorPanel = document.querySelector(".ide-editor");
const terminalPanel = document.querySelector(".ide-terminal");


// ========================================
// File Collection
// ========================================

const pythonFiles = {

    "introduce.py": {

        code: `# A little introduction

def introduce_myself():
    name = "Kristine"
    degree = "Bachelor of Science in Computer Science"
    career_path = "Software Engineering"

    return f"""Hello, World!

            I'm {name}.
            I hold a {degree}
            and am building my career in {career_path}.

            I enjoy learning, building, and solving problems.

            Nice to meet you!
            Let's build something meaningful together."""

print(introduce_myself())`,

        output: [
            "Hello, World!",
            "",
            "I'm Kristine.",
            "I hold a Bachelor of Science in Computer Science",
            "and am building my career in Software Engineering.",
            "",
            "I enjoy learning, building, and solving problems.",
            "",
            "Nice to meet you!",
            "Let's build something meaningful together."
        ]
    },

    "mindset.py": {

        code: `# My developer mindset

def solve_problem(problem):

    while not problem.is_solved():
        analyze()
        research()
        design_solution()
        develop()
        test_and_refine()

    return problem.solution

print(solve_problem(problem))`,

        output: [
            "Understanding the problem...",
            "Researching and learning...",
            "Designing a practical solution...",
            "Turning ideas into code...",
            "Testing and continuously improving...",
            "",
            "More than writing code.",
            "Creating solutions that make a difference."
        ]
    }, "journey.py": {

        code: `# Always a work in progress

def grow():
    principles = [
        "Stay curious.",
        "Continuously upskill.",
        "Embrace challenges.",
        "Pay attention to detail.",
        "Learn from mistakes.",
        "Adapt to change.",
        "Keep building."
    ]

    for principle in principles:
        print(principle)

grow()`,

        output: [
            "Stay curious.",
            "Continuously upskill.",
            "Embrace challenges.",
            "Pay attention to detail.",
            "Learn from mistakes.",
            "Adapt to change.",
            "Keep building."
        ]
    }
};


// ========================================
// IDE State
// ========================================

let activeFile = "introduce.py";
let characterIndex = 0;
let typingTimer;
let executionTimer;
let autoScrollEditor = true;
let autoScrollTerminal = true;
const typingSpeed = 45;

const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
);


// ========================================
// Smart Auto Scroll
// ========================================

function scrollEditor() {
    if (autoScrollEditor) {
        editorPanel.scrollTop = editorPanel.scrollHeight;
    }
}

function scrollTerminal() {
    if (autoScrollTerminal) {
        terminalPanel.scrollTop = terminalPanel.scrollHeight;
    }
}

function resetAutoScroll() {
    autoScrollEditor = true;
    autoScrollTerminal = true;
    editorPanel.scrollTop = 0;
    terminalPanel.scrollTop = 0;
}


// ========================================
// Syntax Highlighting
// ========================================

function highlightCode(code) {

    const escapedCode = code
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    return escapedCode.replace(
        /(#.*$)|("[^"\n]*"?)|\b(def|return|print|while|not|for|in)\b/gm,

        (match, comment, string, keyword) => {
            let className = "";
            if (comment) className = "comment";
            else if (string) className = "string";
            else if (keyword) className = "keyword";

            return `<span class="${className}">${match}</span>`;
        }
    );
}


// ========================================
// Line Numbers
// ========================================

function updateLineNumbers(code) {
    const totalLines = code.split("\n").length;
    lineNumbers.replaceChildren();
    for (let i = 1; i <= totalLines; i++) {
        const line = document.createElement("span");
        line.textContent = i;
        lineNumbers.appendChild(line);
    }
}


// ========================================
// Typing Animation
// ========================================

function typeCode() {
    const code = pythonFiles[activeFile].code;
    if (characterIndex < code.length) {
        characterIndex++;
        const currentCode = code.slice(0, characterIndex);
        typingCode.innerHTML = highlightCode(currentCode);
        updateLineNumbers(currentCode);
        scrollEditor();
        typingTimer = setTimeout(typeCode, typingSpeed);
    } else {
        runButton.disabled = false;
        runButton.classList.add("ready");
    }
}


// ========================================
// Open File
// ========================================

function openFile(filename) {

    if (!Object.hasOwn(pythonFiles, filename)) return;
    clearTimeout(typingTimer);
    clearTimeout(executionTimer);

    activeFile = filename;
    characterIndex = 0;
    typingCode.textContent = "";
    terminalOutput.textContent = "";

    resetAutoScroll();

    runButton.disabled = true;
    runButton.classList.remove("ready");

    fileTabs.forEach(tab => {
        const isActive = tab.dataset.file === activeFile;
        tab.classList.toggle("active", isActive);
        tab.setAttribute("aria-pressed", isActive);
    });

    runButton.setAttribute(
        "aria-label",
        `Run ${activeFile}`
    );

    updateLineNumbers("");

    if (reducedMotion.matches) {
        const code = pythonFiles[activeFile].code;
        typingCode.innerHTML = highlightCode(code);
        updateLineNumbers(code);
        runButton.disabled = false;
    } else {
        typeCode();
    }
}


// ========================================
// Run Active File
// ========================================

function executeCode() {

    clearTimeout(executionTimer);

    runButton.classList.remove("ready");
    runButton.disabled = true;

    const output = pythonFiles[activeFile].output;

    // Reset terminal
    autoScrollTerminal = true;
    terminalOutput.textContent = "";
    terminalPanel.scrollTop = 0;

    let index = 0;

    function displayOutput() {

        if (index < output.length) {
            terminalOutput.textContent += output[index] + "\n";
            scrollTerminal();
            index++;
            executionTimer = setTimeout(displayOutput, 500);
        } else {
            runButton.disabled = false;
        }
    }

    // Start a fresh execution
    terminalOutput.textContent = `$ python ${activeFile}\n\n`;

    if (reducedMotion.matches) {
        terminalOutput.textContent += output.join("\n");
        scrollTerminal();
        runButton.disabled = false;
    } else {
        executionTimer = setTimeout(displayOutput, 500);
    }
}


// ========================================
// Initialize IDE
// ========================================

if (ide && typingCode && lineNumbers &&
    terminalOutput && runButton &&
    editorPanel && terminalPanel) {

    runButton.disabled = true;
    runButton.addEventListener("click", executeCode);

    // Detect manual scrolling and interaction
    ["wheel", "touchmove", "pointerdown", "keydown"]
        .forEach(event => {
            editorPanel.addEventListener(event, () => {
                autoScrollEditor = false;
            });

            terminalPanel.addEventListener(event, () => {
                autoScrollTerminal = false;
            });
        });


    // Start when IDE becomes visible
    const observer = new IntersectionObserver(
        (entries, observer) => {

            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    openFile(activeFile);
                    observer.unobserve(ide);
                }
            });
        },
        { threshold: 0.3 }
    );


    // File tab selection
    fileTabs.forEach(tab => {
        tab.addEventListener("click", () => {
            observer.unobserve(ide);
            openFile(tab.dataset.file);
        });
    });

    observer.observe(ide);
}

function updateRunTooltip(message) {
    runButton.closest(".ide-run-wrapper").title = message;
}