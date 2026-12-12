# Fit Lab 1.1 · OpenAI and design guide

Home gives priority to **Add photos**, a project list and four tools. Open **Dining chair** for five generated views or start with two to eight photos. In a project, the blue pointer tracks the current step. The result screen opens the weakest scored silhouette and keeps **Accept fit** beside **Ask AI**. The generated references informed the layout. The actual workspace uses the current view, masks and computed overlap.

[Image prompts](prompts.md) · [Home and result design](home-result.png) · [AI design](assistant.png) · [Fitting workflow](../../android/PHOTO-TO-GRAMMAR.md)

## Connect on a trusted device

1. Activate Fit Lab with your existing licence. The licence works offline.
2. Go to **Settings → OpenAI connection**. Enter your own OpenAI API key and choose **Use for session**. The default model IDs are `gpt-4.1-mini` and `gpt-image-1.5`. Change them here if your account uses other compatible models. The assistant needs the Responses API and function calling for project tools. Image creation requires a GPT Image model supporting PNG output.
3. Open **Ask Fit Lab AI** to ask a question. The first request tests the key. API requests may cost money. Set a budget on your API account and use a project key with only the endpoint permissions you need. Keep keys out of prompts and project data.
4. **Clear key** removes the session credential and resets the assistant. Reloading the workspace or closing the Android activity also discards it. Do not save keys in browser autofill or share a device session.

The credential is used as the HTTPS authorization header. Fit Lab keeps it in memory only. It never embeds it in a project, an export, a prompt or an installer. Local fitting continues to work without an API connection. A client-held credential can still be exposed by an untrusted browser extension, modified build or compromised device. For a managed deployment, keep shared credentials on a server behind authenticated, rate-limited requests.

## Work on an open project

| Control | What it sends or changes |
| --- | --- |
| Assistant | Sends your prompt, recent chat and the active project's summary, including view names, geometry, camera and available scores. Model responses use `store: false`. OpenAI's API data policies still apply. |
| Full project access | Enables eight tools. The assistant can inspect a view or design, edit dimensions or a camera, generate a fit candidate, audit an accepted fit on supported Android builds, save a validated P3D draft and set a turntable timeline. Tool inputs and outputs may include traced points, masks' metadata, settings, diagnostics or source text. |
| Share photo previews | Separately allows up to eight JPEG previews at up to 640 pixels on the long edge. Original files stay local. |
| Create image | Sends the image prompt and output settings only. Save the returned 1024 × 1024 PNG or add a synthetic concept as a Holdout. Without a current project this creates a new one. A generated image cannot independently verify a physical chair. |

Project edits persist immediately. Export work before asking for substantial changes. The tools operate on the active project. They cannot read arbitrary files, run arbitrary code, get the key, accept a fit, delete projects or publish. Both switches start off. Changing a switch clears the conversation context sent on future turns. **Clear** also removes the current chat, unsaved image and prompt, and turns both switches off.

A turn can use up to three tool calls across four API requests. **Stop** cancels work in progress where possible. Completed edits persist and requests already processed may be billed. Review the candidate before choosing **Accept fit**. If a photo is hard to isolate, trace its outline in Fit and rerun the search.

### Prompts to try

- “Which view has the lowest overlap? Explain how I could check for a bad mask.”
- “Inspect view 2, set its camera yaw to −38 degrees, then run automatic fitting. Compare the best and worst losses.”
- “Read the current grammar and save a separate draft with a wider seat.”
- “Make an eight-second smooth turntable with a small lift in the middle.”
- In **Create image**, try “A full dining chair with a cream woven back, rounded cushion and tapered oak legs, three-quarter view, diffuse studio light against pale blue.”

## Transport and verification

Android uses a fixed host and two HTTPS POST paths, `/v1/responses` and `/v1/images/generations`. The WebView blocks general network loads. The native connection is installed only for an activated workspace. The browser edition uses direct HTTPS requests to the same endpoints. Both reject redirects. Test credentials and simulated API replies in [the browser test](../../android/tests/assistant-browser.py) exercise the two transports without incurring API charges. The Android transport simulation checks JS callbacks. Real device networking and live account access require separate validation.
