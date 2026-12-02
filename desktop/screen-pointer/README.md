# Release hold — security review required

**Do not install, launch, or deploy this pilot on the affected managed endpoint.** A Cortex XDR prevention alert blocked a separately distributed v6 installer. See [SECURITY_REVIEW.md](SECURITY_REVIEW.md) for evidence and approval gates. Existing instructions below are retained as historical design documentation, not directions for use while the hold is active. No endpoint protection changes or alternate execution path are authorized.

---

# Hafize Screen Pointer (Windows pilot)

This is an optional companion in the Hafize repository, not a browser capability or a deployed backend route. It does not start automatically, click answers, submit forms, or install a service. Use only where assistance is permitted.

## Installation (PowerShell)

From this directory with Python 3.10+ installed:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install Pillow pynput
.\.venv\Scripts\python.exe hafize_screen_pointer.py --self-test
```

For local inference, run a vision-capable OpenAI-compatible server on loopback (the default is Ollama at port 11434). Install a compatible vision model first and replace MODEL with the exact installed ID.

```powershell
.\.venv\Scripts\python.exe hafize_screen_pointer.py --arm --model MODEL --dismiss-menu
```

Optional NVIDIA cloud mode requires a separate explicit opt-in and a locally set HAFIZE_SCREEN_API_KEY environment variable. The existing Hafize server's API key is not exposed or reused. Replace MODEL with a verified image-capable NVIDIA model ID. No credentials go into Git.

```powershell
.\.venv\Scripts\python.exe hafize_screen_pointer.py --arm --cloud --model MODEL --dismiss-menu
```

Cloud mode sends the captured region to NVIDIA; provider-side retention is outside this companion's control. Local mode allows only loopback HTTP endpoints. By default the upper 120 client pixels are cropped; adjust --crop-top to exclude toolbar or other sensitive content. This is not automatic redaction. Only arm while the intended application is open and do not capture sensitive data. The optional --dismiss-menu switch sends Escape after the gesture; omit it in apps where Escape would be disruptive.

## Controls

- Three right-button releases within 0.95 s, within 24 pixels, trigger analysis.
- Ctrl+Alt+P pauses/resumes; Ctrl+Alt+Q exits; closing the console also exits.
- Model output is constrained to an answer and normalized target box; low confidence, malformed responses, changed active window or changed frame cancel movement.
- Moving the pointer more than 40 pixels during analysis cancels movement.
- Only the pointer moves; there is no automatic click or answer submission.
- Screenshots are kept in process memory, not written to files or Hafize chat history. The model's self-reported confidence and image coordinates are not independently calibrated, so incorrect pointing remains possible.
- DPI and multi-monitor handling are implemented, but must be verified on actual Windows hardware.

## Verification checklist

1. Run the core self-test. Start with a local practice question and confirm two clicks do nothing.
2. Confirm the third right click triggers exactly one request; check menu dismissal.
3. Check correct target placement at 100%, 125%, 150% DPI and on a second monitor.
4. Switch windows, scroll, move the mouse, or pause during inference; confirm no pointer movement.
5. Check low confidence and invalid JSON cases with a mock provider.
6. Verify real inference and check that no automatic click occurs.
7. Quit and verify the listener stops.

No test on the user's Windows desktop or live model has been performed from the development environment. Rollback: stop the companion; remove this directory. No server changes are required.
