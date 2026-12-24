# Wine Rec iPhone app

The SwiftUI iPhone app for Wine Rec, for Russell.

## Status

Runs from Xcode or the simulator against https://wine-rec.vercel.app; branch `master`.

## How it works

The app uses the same API as the web app. By default it talks to Production; the setting `WINE_REC_API_BASE_URL` points it elsewhere.

## Layout

- `WineRec/`: the SwiftUI source. `project.yml`: what `xcodegen` builds the project from.
- `Tests/`: checks that run without Xcode's test runner. `WineRecUITests/`: UI tests and their sample images.

## Setup

1. Install the full `Xcode.app`, then run `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`.
2. Run `brew install xcodegen`, then `xcodegen generate` in `ios/`. (You can also create the project by hand in Xcode.)
3. Open `WineRec.xcodeproj` and run it.

To use another backend, set `WINE_REC_API_BASE_URL` in the Xcode scheme: `http://127.0.0.1:3001` for a local API in the simulator, or a network or tunnel address for a real phone.

## Usage

Run it from Xcode. `xcodebuild` also builds it for the simulator where full Xcode is installed.

## Operations

**Checks run on GitHub** (`.github/workflows/ios.yml`), so you don't need Xcode for them. The workflow runs:

- on pushes to `claude/ios-*` branches that touch `ios/`, `main/` or the workflow;
- on pull requests that touch `ios/`;
- by hand.

**A push to `master` doesn't run it.** Start it by hand after changing the app.

**Before you act**

- UI tests run outside that workflow use Production unless you point them elsewhere.

## More

- [Main README](../README.md), [DEPLOYMENT.md](../DEPLOYMENT.md). Vault `10 Projects/Wine Rec.md`.

## What the GitHub checks do

One job (`vision-ocr`) scores Apple's text recognition on test images and fails if using word positions makes any of them worse. The other builds and tests the app:

1. Compile and run the plain Swift checks (`Tests/TasteEvidenceCheck.swift`, `Tests/OCRLayoutCheck.swift`).
2. Run Apple's text recognition on `WineRecUITests/Fixtures/two-column-wine-list.jpg` and check that the left column is read before the right (`Tests/VisionLayoutProbe.swift`).
3. Start the isolated local API (`npm run dev:isolated`), so UI tests never send analyses to Production.
4. Build the app, run the UI tests in a simulator, and upload screenshots, the `.xcresult` bundle and the API log as `ios-test-results`.

UI tests read these variables; pass them to `xcodebuild` with the prefix `TEST_RUNNER_`: `WINE_REC_UI_TEST_API_BASE_URL`, `WINE_REC_UI_TEST_WINE_LIST_URL`, `WINE_REC_UI_TEST_ESTIMATES_ONLY`, `WINE_REC_EXTERNAL_TEST_IMAGE_PATH`, `WINE_REC_SCREENSHOT_DIR`.
