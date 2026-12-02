# Hafize Screen Pointer — Security review and release hold

Status: **HOLD — no deployment on the affected managed device until authorized security review is complete.**

## Observed incident

- Date: 2026-12-02, 11:22:05 local (reported by operator).
- Product: Cortex XDR Behavioral Threat Protection.
- Application: Windows Command Processor (cmd.exe).
- Status: c0400067.
- Rule: powershell_cradles.b.
- Blocked artifact: Hafize-Kur-v6.cmd, 24,420 bytes.
- SHA-256 of the copy examined in the development environment: 55fe3e3fae8669f7ca189865fce95a27b19e4eb763ba49cc16306ab112376ef8.
- Static inspection confirmed a PowerShell invocation that decodes embedded Base64, writes a Python file and verifies a hash; other invocations probe the local Ollama API, and the installer invokes pip and may start Ollama. The actual triggering event is unconfirmed without the incident causality chain.
- The hash identifies the inspected copy, not necessarily every copy on the affected machine. The rule name is not evidence that the file is benign or malicious. No false-positive determination has been made.

## Immediate handling

Do not rerun, repackage for execution, restore from quarantine, change interpreter, weaken policy, or switch to an earlier release on the affected device. Do not disable XDR or add an exclusion. Stop any existing Screen Pointer instance if it is running. Preserve the original artifact and alert for authorized IT/security review. Do not send personal identifiers or screenshots of protected institutional data to the public repository.

The repository pilot and the distributed v6 installer are distinct artifacts. PR #1272 remains a draft; do not merge or release the Windows companion until the review gates below are met.

## Capability inventory and least privilege

| Capability | Review requirement |
|---|---|
| Global mouse event listener | High sensitivity: explicit authorization, visible status, narrowly scoped session and easy stop |
| Active window capture | High sensitivity: explicit per-session consent, approved content only, visible indication, no hidden capture |
| Physical cursor movement | High sensitivity: no clicks or submissions; verify foreground and cancel on interaction |
| Local Ollama | Separately approved local service; loopback-only; verify service identity and permitted model |
| Cloud vision | Disabled in managed profile; separate authorization and data-processing review required |
| Dependencies | Version inventory, hashes, license review and vulnerability assessment |
| Telemetry | No screenshot, prompt, credentials, clipboard, user names or full paths in logs |
| Startup persistence | Off; not part of this review release |
| Installation | IT-managed deployment only after approval, no unapproved bootstrap chain |

## Proposed architecture (not yet implemented)

The approval boundary is organizational, not merely a preference checkbox. Security owners determine which capabilities may exist on managed devices. A future package may use a standard auditable Windows distribution process with an organization-approved publisher, signed artifacts, reviewed SBOM and controlled deployment. Packaging or signing does not imply XDR approval. No alternate execution mechanism is provided by this review.

A separate inert UI prototype may exercise consent text and status presentation without capture, model calls, global hooks, pointer movement, network, installation or startup registration.

## Threat and failure cases

- Untrusted screen content must not become executable instructions.
- A foreground-window change, scrolling, user interaction, pause or stale model result invalidates pointer targets.
- An uncertain model answer or ambiguous target must not cause movement.
- Do not use on assessments where assistance is prohibited.
- Local inference still processes confidential data; local-only does not establish institutional authorization.
- Logs must be sanitized; support exports require user review before sharing.
- Dependency/model provenance, license and update path must be established independently.

## Release checklist — all required

1. Security owner has reviewed the original alert and causality chain; incident disposition recorded.
2. Written approval specifies target device group, user purpose, data handling and permitted capabilities.
3. Exact source commit, dependency lock/SBOM, binary hash and publisher/signing chain reviewed.
4. Test environment approved by IT, with endpoint protections active and unchanged.
5. Security and functional tests include denial, cancellation, DPI, multi-monitor, stale frame and no automatic click.
6. Deployment and rollback owned by IT; no unattended installation or persistence.
7. Security owner explicitly authorizes release of the exact reviewed artifact.

If any condition is missing or unknown, release stays on HOLD.

## Rollback and reporting

IT should follow its own incident handling process, including retention and removal decisions. Provide original alert, artifact hash, source PR and business purpose. Do not claim approval, successful security scan, or safe installation before evidence exists.


## Comparative static inspection — 2026-12-02

Both available installer copies were examined as data in the isolated development environment. Neither was executed; no endpoint policy was changed.

| Artifact | Size (bytes) | SHA-256 |
|---|---:|---|
| Hafize-Kur-v5.cmd | 6,990 | b0f3137ef0e9397d8f55b66abb93d9227ac4f8af802d4a552ce46da53fde943c |
| Hafize-Kur-v6.cmd | 24,420 | 55fe3e3fae8669f7ca189865fce95a27b19e4eb763ba49cc16306ab112376ef8 |

The operator reports that v5 ran and v6 was blocked. Static inspection found changes in distribution and dependency composition, including an additional image-processing dependency and a different source-delivery implementation. The v6 embedded Python content was decoded as data and parsed into an AST without executing it; its imports include Windows integration, screen-image handling and global input listeners. Both versions retain sensitive endpoint capabilities and PowerShell invocation. Neither artifact is approved by the absence of an observed block.

These observations are not an XDR causality analysis or a false-positive finding. Exact rule-trigger evidence requires the security owner's incident telemetry. No alternative installer, rollback to v5, execution-path changes or evasion testing are authorized. The hold applies to both versions on the affected managed endpoint. Study Engine is an independent learning workspace, not a replacement mechanism for the blocked functionality.

## v4 baseline review — 2026-12-02

Inspected the available Hafize-Kur-v4.cmd copy as data only (6,981 bytes; SHA-256 7eb6d93e7b9020a3684b549fe5c094ab935abf7312fdcfde2df626cf82bd93cf). Retrieved the exact referenced Python source at commit e90ac33de6a66701bfab7c70be2015a1ce71b8d6; its Git blob ID matched the installer reference (9d9558a233abfc1d4dc705308211741cc2ece019). No installer or runtime executed. The v4 baseline includes active-window screen acquisition, global input listeners, synthetic keyboard input, local inference and pointer movement; lack of automatic mouse clicking does not mean lack of OS interaction. Confidence values are model estimates, not independent accuracy measurements. Coordinate fidelity, DPI behavior, stale observations, and cancellation races require authorized functional and security validation. A prior lack of blocking is not approval. The same release hold applies to v4. No revised executable or installation path is supplied.

Added a regression for the existing inert review prototype. Across 128 simulated checklist combinations and seven synthetic scenarios, all 2,816 invariant checks passed in a JavaScript execution environment: real capabilities remain disabled and delayed simulated completions cannot revive a stopped, reset or revoked session. This validates only the review-state model; it does not validate the Windows runtime, model accuracy, coordinate precision, or endpoint approval. No capture, global hook, inference, or pointer movement was added or tested.
