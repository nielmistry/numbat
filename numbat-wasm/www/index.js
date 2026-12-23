import init, { setup_panic_hook, Numbat, FormatType } from "./pkg/numbat_wasm.js";

async function fetch_exchange_rates() {
    try {
        const response = await fetch("https://numbat.dev/ecb-exchange-rates.php");

        if (!response.ok) {
            return;
        }

        const xml_content = await response.text();
        numbat.set_exchange_rates(xml_content);
    } catch (error) {
        console.error("Failed to load currency exchange rates from the European Central Bank");
        // Load the units anyway
        numbat.interpret("use units::currencies");
        return;
    }
}

function create_numbat_instance() {
    return Numbat.new(true, true, FormatType.JqueryTerminal);
}

function updateUrlQuery(query) {
    let url = new URL(window.location);
    if (query == null) {
        url.searchParams.delete('q');
    } else {
        url.searchParams.set('q', query);
    }

    history.replaceState(null, null, url);
}

const PUBCHEM_PROPERTIES = "ConnectivitySMILES,IUPACName,ExactMass,MolecularWeight";

async function fetch_pubchem_compound(name) {
    try {
        const encoded = encodeURIComponent(name.trim());
        const lookup = /^\d+$/.test(name.trim()) ? "cid" : "name";
        const url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/${lookup}/${encoded}/property/${PUBCHEM_PROPERTIES}/JSON`;
        const response = await fetch(url);
        if (!response.ok) return;
        const json = await response.text();
        numbat.set_pubchem_data(name.trim().toLowerCase(), json);
    } catch (e) {
        console.error("Failed to fetch PubChem data for:", name, e);
    }
}

async function prefetch_compounds(input) {
    const pattern = /compound\s*\(\s*["']([^"']+)["']\s*\)/g;
    const fetches = [];
    let match;
    while ((match = pattern.exec(input)) !== null) {
        fetches.push(fetch_pubchem_compound(match[1]));
    }
    if (fetches.length > 0) {
        await Promise.all(fetches);
    }
}

async function interpret(input) {
    // Skip empty lines or comments
    var input_trimmed = input.trim();
    if (input_trimmed === "" || (input_trimmed[0] === "#" && input_trimmed.indexOf("\n") == -1)) {
        return;
    }

    var cmd_result = numbat.try_run_command(input);

    if (cmd_result.is_command) {
        if (cmd_result.should_reset) {
            numbat = create_numbat_instance();
            numbat.interpret("use units::currencies");
            combined_input = "";
            updateUrlQuery(null);
            this.clear();
        } else if (cmd_result.should_clear) {
            this.clear();
        }

        return cmd_result.output;
    }

    // Pre-fetch any PubChem compounds referenced in the input
    await prefetch_compounds(input);

    // Not a command - interpret as Numbat code
    var result = numbat.interpret(input);

    if (!result.is_error) {
        combined_input += input.trim() + "⏎";
        updateUrlQuery(combined_input);
    }

    return result.output;
}

const parsedTerminalHeightInPixels = parseInt(
    getComputedStyle(document.documentElement).getPropertyValue(
        "--terminal-height"
    ),
    10
);

function setup() {
    $(document).ready(function () {
        var term = $('#terminal').terminal(interpret, {
            greetings: false,
            name: "terminal",
            height: parsedTerminalHeightInPixels,
            prompt: "[[;;;prompt]>>> ]",
            checkArity: false,
            historySize: 200,
            historyFilter(line) {
                return line.trim() !== "";
            },
            completion(inp, cb) {
                cb(numbat.get_completions_for(inp));
            },
            keymap: {
                'TAB': function(e, original) {
                    // Handle unicode completion (e.g., \alpha -> α)
                    var cmd = this.get_command();
                    var unicodeResult = numbat.get_unicode_completion(cmd);
                    if (unicodeResult.length === 2) {
                        var patternLen = unicodeResult[0];
                        var replacement = unicodeResult[1];
                        var newCmd = cmd.slice(0, -patternLen) + replacement;
                        this.set_command(newCmd);
                    } else {
                        original(e);
                    }
                }
            }
        });

        // Swap out the skeleton loader with the terminal to prevent layout shifting.
        document.getElementById("skeleton-loader").classList.add("hidden");
        document.getElementById("terminal").classList.remove("hidden");

        setupMobileExperience(term);

        // evaluate expression in query string if supplied (via opensearch)
        if (location.search) {
            var queryParams = new URLSearchParams(location.search);
            if (queryParams.has("q")) {
                // feed in the query line by line, as if the user typed it in
                for (const line of queryParams.get("q").split("⏎")) {
                    if (line.trim().length > 0) {
                        term.exec(line.trim() + "\n");
                    }
                }
            }
        }
    });
}

function isTouchMobileDevice() {
    const ua = navigator.userAgent || "";
    const isIPadUA = /iPad/i.test(ua);
    // iPadOS 13+ Safari reports a desktop Mac UA by default, but exposes multi-touch.
    const isIPadOS = /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
    const isAndroid = /Android/i.test(ua);
    const isCoarseOnly =
        window.matchMedia("(pointer: coarse)").matches &&
        window.matchMedia("(hover: none)").matches;
    return isIPadUA || isIPadOS || isAndroid || isCoarseOnly;
}

function setupMobileExperience(term) {
    const mobileQuery = window.matchMedia("(max-width: 600px)");
    const forceTouchMobile = isTouchMobileDevice();
    function isMobileMode() {
        return forceTouchMobile || mobileQuery.matches;
    }
    const contentEl = document.getElementById("content");
    const terminalEl = document.getElementById("terminal");
    const form = document.getElementById("mobile-input-form");
    const input = document.getElementById("mobile-input");
    const completionsEl = document.getElementById("mobile-completions");
    const btnPrev = document.getElementById("mobile-btn-prev");
    const btnNext = document.getElementById("mobile-btn-next");
    const btnTab = document.getElementById("mobile-btn-tab");
    const btnArrow = document.getElementById("mobile-btn-arrow");
    const btnCopy = document.getElementById("mobile-btn-copy");
    const btnPaste = document.getElementById("mobile-btn-paste");
    const btnClear = document.getElementById("mobile-btn-clear");
    const btnRun = document.getElementById("mobile-btn-run");

    if (!contentEl || !terminalEl || !form || !input) {
        return;
    }

    // Prevent buttons from stealing focus from #mobile-input so the mobile keyboard stays open.
    function keepInputFocus(el) {
        if (!el) {
            return;
        }
        el.addEventListener("pointerdown", function (e) {
            e.preventDefault();
        });
        el.addEventListener("mousedown", function (e) {
            e.preventDefault();
        });
    }

    function ensureInputFocused() {
        if (document.activeElement !== input) {
            input.focus();
        }
    }

    [btnPrev, btnNext, btnTab, btnArrow, btnCopy, btnPaste, btnClear, btnRun].forEach(keepInputFocus);

    let historyIndex = -1;
    let draftInput = "";
    let feedbackTimers = new WeakMap();
    let lastViewportHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight;

    function scrollTerminalToBottom() {
        const scroller = terminalEl.querySelector(".terminal-scroller");
        if (scroller) {
            scroller.scrollTop = scroller.scrollHeight;
        }
    }

    function autoResizeInput() {
        input.style.height = "auto";
        input.style.height = Math.min(input.scrollHeight, 112) + "px";
    }

    function hideCompletions() {
        completionsEl.innerHTML = "";
        completionsEl.classList.add("hidden");
    }

    function flashButton(btn, label, originalLabel) {
        const prevTimer = feedbackTimers.get(btn);
        if (prevTimer) {
            clearTimeout(prevTimer);
        }
        btn.textContent = label;
        btn.classList.add("is-feedback");
        const timer = setTimeout(() => {
            btn.textContent = originalLabel;
            btn.classList.remove("is-feedback");
        }, 1400);
        feedbackTimers.set(btn, timer);
    }

    function syncVisualViewport() {
        if (!isMobileMode()) {
            contentEl.style.height = "";
            contentEl.style.top = "";
            return;
        }

        const vv = window.visualViewport;
        if (vv) {
            contentEl.style.height = vv.height + "px";
            contentEl.style.top = vv.offsetTop + "px";
            if (vv.height < lastViewportHeight) {
                requestAnimationFrame(scrollTerminalToBottom);
            }
            lastViewportHeight = vv.height;
        } else {
            contentEl.style.height = window.innerHeight + "px";
            contentEl.style.top = "0px";
        }
    }

    function applyMobileMode(isMobile) {
        document.documentElement.classList.toggle("mobile-input-active", isMobile);
        document.body.classList.toggle("mobile-input-active", isMobile);
        if (isMobile) {
            term.focus(false);
            term.disable();
            syncVisualViewport();
            requestAnimationFrame(scrollTerminalToBottom);
        } else {
            contentEl.style.height = "";
            contentEl.style.top = "";
            hideCompletions();
            term.enable();
        }
    }

    // Prevent jQuery Terminal from stealing focus when tapping output on mobile
    terminalEl.addEventListener("pointerdown", function (e) {
        if (isMobileMode()) {
            e.stopPropagation();
        }
    }, true);

    terminalEl.addEventListener("touchstart", function (e) {
        if (isMobileMode()) {
            e.stopPropagation();
        }
    }, true);

    terminalEl.addEventListener("click", function (e) {
        if (isMobileMode() && e.target.tagName !== "A") {
            e.stopPropagation();
        }
    }, true);

    // Prevent browser window drift when focusing input on iOS Safari
    window.addEventListener("scroll", function () {
        if (isMobileMode() && (window.scrollX !== 0 || window.scrollY !== 0)) {
            window.scrollTo(0, 0);
        }
    }, { passive: true });

    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", syncVisualViewport);
        window.visualViewport.addEventListener("scroll", syncVisualViewport);
    }
    window.addEventListener("resize", syncVisualViewport);

    if (typeof mobileQuery.addEventListener === "function") {
        mobileQuery.addEventListener("change", function () {
            applyMobileMode(isMobileMode());
        });
    } else if (typeof mobileQuery.addListener === "function") {
        mobileQuery.addListener(function () {
            applyMobileMode(isMobileMode());
        });
    }

    function submitMobileInput() {
        const value = input.value;
        if (value.trim() === "") {
            ensureInputFocused();
            return;
        }

        hideCompletions();
        historyIndex = -1;
        draftInput = "";
        input.value = "";
        autoResizeInput();

        // Terminal is disabled on mobile, so exec() runs without touching #mobile-input focus.
        term.exec(value);
        requestAnimationFrame(() => {
            scrollTerminalToBottom();
            ensureInputFocused();
        });
    }

    form.addEventListener("submit", function (e) {
        e.preventDefault();
        submitMobileInput();
    });

    input.addEventListener("input", function () {
        historyIndex = -1;
        autoResizeInput();
        hideCompletions();
    });

    input.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submitMobileInput();
        } else if (e.key === "Escape") {
            hideCompletions();
        }
    });

    input.addEventListener("focus", function () {
        setTimeout(() => {
            syncVisualViewport();
            scrollTerminalToBottom();
        }, 120);
    });

    function getHistoryItems() {
        try {
            return term.history().data();
        } catch (_err) {
            return [];
        }
    }

    btnPrev.addEventListener("click", function () {
        const items = getHistoryItems();
        if (items.length === 0) {
            return;
        }
        if (historyIndex === -1) {
            draftInput = input.value;
            historyIndex = items.length - 1;
        } else if (historyIndex > 0) {
            historyIndex -= 1;
        }
        input.value = items[historyIndex] || "";
        autoResizeInput();
        hideCompletions();
        input.focus();
        const len = input.value.length;
        input.setSelectionRange(len, len);
    });

    btnNext.addEventListener("click", function () {
        const items = getHistoryItems();
        if (historyIndex === -1) {
            return;
        }
        if (historyIndex < items.length - 1) {
            historyIndex += 1;
            input.value = items[historyIndex] || "";
        } else {
            historyIndex = -1;
            input.value = draftInput;
        }
        autoResizeInput();
        hideCompletions();
        input.focus();
        const len = input.value.length;
        input.setSelectionRange(len, len);
    });

    function replaceTokenBeforeCursor(replacement) {
        const cursor = input.selectionStart != null ? input.selectionStart : input.value.length;
        const end = input.selectionEnd != null ? input.selectionEnd : cursor;
        const before = input.value.slice(0, cursor);
        const after = input.value.slice(end);
        const tokenMatch = before.match(/([a-zA-Z0-9_°µα-ωΑ-Ω\\]+)$/);
        const start = tokenMatch ? cursor - tokenMatch[0].length : cursor;
        input.value = input.value.slice(0, start) + replacement + after;
        const newPos = start + replacement.length;
        input.focus();
        input.setSelectionRange(newPos, newPos);
        autoResizeInput();
        hideCompletions();
    }

    btnTab.addEventListener("click", function () {
        const cursor = input.selectionStart != null ? input.selectionStart : input.value.length;
        const before = input.value.slice(0, cursor);
        const after = input.value.slice(cursor);

        // First try unicode completion (e.g., \alpha -> α)
        const unicodeResult = numbat.get_unicode_completion(before);
        if (unicodeResult.length === 2) {
            const patternLen = unicodeResult[0];
            const replacement = unicodeResult[1];
            const prefix = before.slice(0, -patternLen) + replacement;
            input.value = prefix + after;
            input.focus();
            input.setSelectionRange(prefix.length, prefix.length);
            autoResizeInput();
            hideCompletions();
            return;
        }

        const tokenMatch = before.match(/([a-zA-Z0-9_°µα-ωΑ-Ω\\]+)$/);
        const token = tokenMatch ? tokenMatch[0] : "";
        const completions = token ? numbat.get_completions_for(token) : [];
        if (!completions || completions.length === 0) {
            ensureInputFocused();
            return;
        }

        if (completions.length === 1) {
            replaceTokenBeforeCursor(completions[0]);
            return;
        }

        completionsEl.innerHTML = "";
        for (const candidate of completions.slice(0, 20)) {
            const pill = document.createElement("button");
            pill.type = "button";
            pill.className = "mobile-completion-pill";
            pill.textContent = candidate;
            pill.setAttribute("role", "option");
            keepInputFocus(pill);
            pill.addEventListener("click", function () {
                replaceTokenBeforeCursor(candidate);
            });
            completionsEl.appendChild(pill);
        }
        completionsEl.classList.remove("hidden");
        ensureInputFocused();
    });

    function getLastOutputText() {
        const outputNodes = terminalEl.querySelectorAll(".terminal-output > div:not(.terminal-command)");
        for (let i = outputNodes.length - 1; i >= 0; i--) {
            const text = (outputNodes[i].innerText || outputNodes[i].textContent || "").trim();
            if (text.length > 0) {
                return text;
            }
        }
        return "";
    }

    function copyTextFallback(text) {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try {
            ok = document.execCommand("copy");
        } catch (_err) {
            ok = false;
        }
        document.body.removeChild(ta);
        return ok;
    }

    btnCopy.addEventListener("click", async function () {
        const text = getLastOutputText();
        if (!text) {
            flashButton(btnCopy, "Empty", "Copy");
            return;
        }
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                flashButton(btnCopy, "Copied!", "Copy");
            } else if (copyTextFallback(text)) {
                flashButton(btnCopy, "Copied!", "Copy");
            } else {
                flashButton(btnCopy, "Failed", "Copy");
            }
        } catch (_err) {
            if (copyTextFallback(text)) {
                flashButton(btnCopy, "Copied!", "Copy");
            } else {
                flashButton(btnCopy, "Failed", "Copy");
            }
        }
    });

    btnPaste.addEventListener("click", async function () {
        try {
            if (navigator.clipboard && navigator.clipboard.readText) {
                const text = await navigator.clipboard.readText();
                if (text) {
                    const start = input.selectionStart != null ? input.selectionStart : input.value.length;
                    const end = input.selectionEnd != null ? input.selectionEnd : start;
                    input.value = input.value.slice(0, start) + text + input.value.slice(end);
                    const nextPos = start + text.length;
                    input.setSelectionRange(nextPos, nextPos);
                    autoResizeInput();
                    hideCompletions();
                }
            } else {
                flashButton(btnPaste, "Hold", "Paste");
            }
        } catch (_err) {
            flashButton(btnPaste, "Hold", "Paste");
        }
        input.focus();
    });

    btnArrow.addEventListener("click", function () {
        const start = input.selectionStart != null ? input.selectionStart : input.value.length;
        const end = input.selectionEnd != null ? input.selectionEnd : start;
        const before = input.value.slice(0, start);
        const after = input.value.slice(end);
        const needsLeadingSpace = before.length > 0 && !/\s$/.test(before);
        const needsTrailingSpace = after.length === 0 || !/^\s/.test(after);
        const insertText = (needsLeadingSpace ? " " : "") + "->" + (needsTrailingSpace ? " " : "");
        input.value = before + insertText + after;
        const nextPos = start + insertText.length;
        ensureInputFocused();
        input.setSelectionRange(nextPos, nextPos);
        historyIndex = -1;
        autoResizeInput();
        hideCompletions();
    });

    btnClear.addEventListener("click", function () {
        term.clear();
        hideCompletions();
        ensureInputFocused();
    });

    applyMobileMode(isMobileMode());
}

var numbat;
var combined_input = "";

async function main() {
    await init();

    setup_panic_hook();

    numbat = create_numbat_instance();
    combined_input = "";

    // Load KeyboardEvent polyfill for old browsers
    keyboardeventKeyPolyfill.polyfill();

    fetch_exchange_rates().then(setup);
}

main();

if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
    });
}
